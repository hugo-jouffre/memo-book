import AVFoundation
import Foundation
import MemoBookCore
import Observation

/// Un vocal terminé, prêt à partir vers l'API.
public struct RecordedAudio: Sendable, Hashable {
    public let data: Data
    public let filename: String
    public let mimeType: String
    public let duration: TimeInterval
    public let recordedAt: Date

    /// L'initialiseur est **public** parce que le vocal ne naît plus seulement
    /// du micro : il se relit aussi de la file d'attente, quand il a passé la
    /// nuit sur le disque en attendant le réseau. Voir ``PendingRecordingStore``.
    public init(
        data: Data,
        filename: String,
        mimeType: String,
        duration: TimeInterval,
        recordedAt: Date
    ) {
        self.data = data
        self.filename = filename
        self.mimeType = mimeType
        self.duration = duration
        self.recordedAt = recordedAt
    }
}

public enum RecordingError: Error, LocalizedError {
    case permissionDenied
    case sessionUnavailable(any Error)
    case recorderUnavailable(any Error)
    case emptyRecording

    public var errorDescription: String? {
        switch self {
        case .permissionDenied:
            "MemoBook a besoin du micro pour enregistrer tes souvenirs. Autorise l’accès dans Réglages."
        case .sessionUnavailable:
            "Le micro est occupé par une autre application."
        case .recorderUnavailable:
            "L’enregistrement n’a pas pu démarrer."
        case .emptyRecording:
            "L’enregistrement est vide, réessaie."
        }
    }
}

/// Capture d'un vocal.
///
/// Confiné au `MainActor` : `AVAudioRecorder` n'est pas `Sendable` et son
/// niveau alimente directement l'interface, donc il n'y a rien à gagner à le
/// faire vivre ailleurs.
@MainActor
@Observable
public final class AudioRecorder {
    /// Un enregistrement est **ouvert** : il tourne, ou il est en pause. Ce
    /// n'est pas la même chose que « le micro capte » — voir ``isCapturing``.
    public private(set) var isRecording = false

    /// L'enregistrement est ouvert mais suspendu. Le fichier est conservé, la
    /// reprise écrit à la suite.
    public private(set) var isPaused = false

    /// Niveau normalisé entre 0 et 1, pour la waveform.
    public private(set) var level: Double = 0

    /// Ce que le **fichier** contient déjà, en secondes, pauses déduites.
    ///
    /// Lu sur `AVAudioRecorder.currentTime`, et non plus à l'horloge murale
    /// (03/10/2026) : le crédit du jour se compte sur ce chiffre pendant qu'on
    /// parle, et le serveur relit la durée dans le fichier. Un appel qui
    /// interrompt la session, un passage en arrière-plan, un enregistreur qui
    /// démarre avec un temps de retard — l'horloge les comptait, le fichier
    /// non, et la barre aurait coupé trop tôt.
    public private(set) var elapsed: TimeInterval = 0

    /// ``elapsed`` en millisecondes — l'unité du crédit du jour.
    public var elapsedMilliseconds: Int { Int((elapsed * 1000).rounded(.down)) }

    /// Le micro capte en ce moment : ni arrêté, ni en pause. C'est ce que
    /// l'interface anime.
    public var isCapturing: Bool { isRecording && !isPaused }

    private var recorder: AVAudioRecorder?

    /// Le jour raconté : l'instant où l'enregistrement s'est ouvert.
    private var openedAt: Date?

    private var meterTask: Task<Void, Never>?
    private var fileURL: URL?

    /// Où le vocal se garde pendant qu'on parle, quand il doit survivre à
    /// l'app — voir ``VoiceDraft``. `nil` : un fichier temporaire, comme pour
    /// la feuille de l'accueil.
    private var keptIn: VoiceDraft?

    /// Ce que contiennent les morceaux déjà clos : le `currentTime` de
    /// l'enregistreur ne parle que du morceau ouvert.
    private var closedDuration: TimeInterval = 0

    /// **Ce qui a suspendu la capture**, quand elle l'est : le voyageur ou le
    /// système (T323). C'est ce qui permet de ne pas reprendre tout seul un
    /// vocal que le voyageur avait mis en pause — voir
    /// ``RecordingInterruption``.
    private var pauseCause: RecordingInterruption.PauseCause?

    /// L'écoute des interruptions du système, vivante tant qu'un vocal l'est.
    private var interruptions: Task<Void, Never>?

    /// **La Live Activity du vocal en cours** (T323) : la forme d'onde dans la
    /// Dynamic Island et sur l'écran verrouillé.
    ///
    /// Elle est tenue **ici**, et non dans les écrans, parce que c'est cette
    /// classe — et elle seule — qui sait quand la capture commence, s'arrête,
    /// et se fait interrompre par un appel. Voir ``RecordingActivityCenter``.
    private let activity = RecordingActivityCenter()

    /// AAC dans un conteneur MPEG-4 : lu tel quel par l'API de transcription,
    /// et bien plus léger qu'un WAV pour l'upload en itinérance.
    private static let settings: [String: Any] = [
        AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
        AVSampleRateKey: 44_100.0,
        AVNumberOfChannelsKey: 1,
        AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
    ]

    public init() {}

    /// Ouvre le micro.
    ///
    /// - Parameter tripName: le voyage qu'on raconte, pour la Dynamic Island.
    ///   `nil` quand l'écran ne le connaît pas : l'îlot écrit alors « Ton
    ///   carnet ». Il ne décide de rien — la destination du vocal est l'affaire
    ///   de l'écran qui l'envoie.
    /// - Parameter draft: où garder le vocal pendant qu'on parle, pour le
    ///   retrouver si l'app meurt (T328).
    public func start(tripName: String? = nil, keepingIn draft: VoiceDraft? = nil) async throws {
        guard !isRecording else { return }
        guard await RecordingPermission.request() else { throw RecordingError.permissionDenied }

        try openSession()

        let now = Date.now
        do {
            let url: URL
            if let draft {
                try draft.open(at: now)
                url = try draft.nextSegment()
            } else {
                url = FileManager.default.temporaryDirectory
                    .appendingPathComponent("memo-\(UUID().uuidString).m4a")
            }
            try openFile(at: url)
        } catch {
            throw RecordingError.recorderUnavailable(error)
        }

        keptIn = draft
        closedDuration = 0
        openedAt = now
        isRecording = true
        isPaused = false
        pauseCause = nil
        elapsed = 0
        startMetering()
        listenForInterruptions()
        activity.begin(tripName: tripName)
    }

    private func openSession() throws {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.duckOthers])
            try session.setActive(true)
        } catch {
            throw RecordingError.sessionUnavailable(error)
        }
    }

    private func openFile(at url: URL) throws {
        let recorder = try AVAudioRecorder(url: url, settings: Self.settings)
        recorder.isMeteringEnabled = true
        recorder.record()
        self.recorder = recorder
        fileURL = url
    }

    /// **Reprend le vocal qu'un lancement précédent a laissé** (T328), en
    /// pause : le micro ne se rouvre jamais tout seul. ``resume()`` continue
    /// dans un nouveau morceau, ``stop()`` rend le tout.
    ///
    /// - Returns: `false` quand il n'y a rien d'audible à reprendre.
    @discardableResult
    public func restore(from draft: VoiceDraft) -> Bool {
        guard !isRecording, let openedAt = draft.openedAt else { return false }
        let duration = draft.duration
        guard duration > 0 else { return false }

        keptIn = draft
        closedDuration = duration
        elapsed = duration
        self.openedAt = openedAt
        isRecording = true
        isPaused = true
        pauseCause = .traveller
        level = 0
        return true
    }

    /// **Un appel, Siri, une autre app qui prend le micro** (T323).
    ///
    /// Personne n'écoutait : en premier plan la barre cessait simplement
    /// d'avancer, et on finissait par s'en apercevoir. En arrière-plan, non —
    /// et c'est tout l'objet de T323. La règle de ce qu'on en fait est dans
    /// ``RecordingInterruption``, où elle se teste sans micro.
    private func listenForInterruptions() {
        interruptions?.cancel()
        interruptions = Task { [weak self] in
            for await event in Self.interruptionEvents() {
                self?.handle(event)
            }
        }
    }

    /// Les interruptions du système, réduites à ce que la règle comprend.
    ///
    /// ⚠️ **La traduction se fait ici, hors de l'acteur.** `Notification`
    /// n'est pas `Sendable` : la faire voyager jusqu'au `MainActor` ne passe
    /// pas la concurrence stricte de Swift 6. Seule ``RecordingInterruption``
    /// `.Event`, qui l'est, traverse.
    private nonisolated static func interruptionEvents() -> AsyncStream<RecordingInterruption.Event> {
        AsyncStream { continuation in
            // `nonisolated(unsafe)` : le jeton d'observation n'est pas
            // `Sendable`, et il ne sert qu'à le retirer. Rien ne le lit
            // ailleurs.
            nonisolated(unsafe) let observer = NotificationCenter.default.addObserver(
                forName: AVAudioSession.interruptionNotification,
                object: nil,
                queue: nil
            ) { notification in
                if let event = event(of: notification) { continuation.yield(event) }
            }
            continuation.onTermination = { _ in
                NotificationCenter.default.removeObserver(observer)
            }
        }
    }

    /// Ce que dit la notification d'iOS, dans les termes de la règle.
    private nonisolated static func event(of notification: Notification) -> RecordingInterruption.Event? {
        guard
            let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: raw)
        else { return nil }

        switch type {
        case .began:
            return .began
        case .ended:
            let options = (notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt).map(
                AVAudioSession.InterruptionOptions.init(rawValue:)
            )
            return .ended(shouldResume: options?.contains(.shouldResume) ?? false)
        @unknown default:
            return nil
        }
    }

    private func handle(_ event: RecordingInterruption.Event) {
        guard isRecording else { return }

        switch RecordingInterruption.decide(event, pausedBy: pauseCause) {
        case .suspend:
            // iOS a **déjà** arrêté la capture : on ne fait que l'inscrire,
            // pour que l'écran cesse de prétendre qu'on enregistre.
            refreshElapsed()
            stopMetering()
            isPaused = true
            pauseCause = .interruption
            level = 0
            // 🔴 **L'îlot doit le dire aussi.** Sans cette ligne, il
            // continuerait d'afficher un chrono qui court pendant tout l'appel
            // téléphonique — le mensonge exact que T323 défait.
            activity.pause(elapsed: elapsed)
        case .resume:
            // La session a été désactivée sous nos pieds : la rouvrir avant
            // de reprendre, sinon `record()` échoue sans rien dire.
            try? AVAudioSession.sharedInstance().setActive(true)
            try? resume()
        case .stayPaused:
            break
        }
    }

    /// Suspend la capture sans rien perdre : le fichier reste ouvert et
    /// ``resume()`` écrit à la suite. C'est le geste du bouton « pause » de la
    /// feuille d'enregistrement — on reprend son souffle, on ne s'arrête pas.
    public func pause() {
        guard isRecording, !isPaused else { return }

        // Le temps du fichier relevé **avant** la pause : c'est lui que la
        // barre affiche pendant qu'elle dure, et la reprise repart de là.
        refreshElapsed()
        recorder?.pause()
        stopMetering()
        isPaused = true
        pauseCause = .traveller
        activity.pause(elapsed: elapsed)
        // Le niveau retombe : une waveform figée à mi-hauteur laisserait croire
        // que le micro entend encore quelque chose.
        level = 0
    }

    /// - Throws: quand un vocal retrouvé au lancement ne peut pas rouvrir le
    ///   micro. Il reste alors en pause, et entier.
    public func resume() throws {
        guard isRecording, isPaused else { return }

        if recorder == nil, let keptIn {
            guard RecordingPermission.current == .granted else { throw RecordingError.permissionDenied }
            try openSession()
            do {
                try openFile(at: try keptIn.nextSegment())
            } catch {
                throw RecordingError.recorderUnavailable(error)
            }
            listenForInterruptions()
            activity.begin(tripName: nil)
        } else {
            recorder?.record()
        }
        isPaused = false
        pauseCause = nil
        startMetering()
        activity.resume(elapsed: elapsed)
    }

    /// **Met le vocal de côté sans rien perdre** : l'écran s'en va, ce qui a
    /// été dit reste (T252).
    ///
    /// C'est ``pause()`` vu de l'extérieur, et c'est exprès : l'appelant n'a
    /// pas à savoir si l'on captait encore — il dit « je ne regarde plus »,
    /// l'enregistreur en tire la seule conséquence qui ne perde rien. Un vocal
    /// déjà suspendu ne bouge pas.
    public func keepForLater() {
        guard isCapturing else { return }
        pause()
    }

    /// Relève le temps du fichier. Seulement pendant que l'enregistreur
    /// tourne : en pause ou arrêté, `currentTime` n'a pas toujours de sens —
    /// on garde alors le dernier relevé, qui ne bouge pas plus que le fichier.
    private func refreshElapsed() {
        guard let recorder, recorder.isRecording else { return }
        elapsed = max(elapsed, closedDuration + recorder.currentTime)
    }

    /// Arrête et renvoie le vocal. `nil` si aucun enregistrement n'était en cours.
    public func stop() throws -> RecordedAudio? {
        guard let openedAt, recorder != nil || keptIn != nil else { return nil }

        refreshElapsed()
        let duration = elapsed

        recorder?.stop()
        stopMetering()
        recorder = nil

        let url: URL
        if let keptIn {
            url = FileManager.default.temporaryDirectory
                .appendingPathComponent("memo-\(UUID().uuidString).m4a")
            do {
                try VoiceDraftJoiner.join(keptIn.segments, into: url)
            } catch {
                // Rien n'est jeté : le vocal reste en pause, sur le disque.
                closedDuration = duration
                isPaused = true
                pauseCause = .traveller
                level = 0
                throw RecordingError.recorderUnavailable(error)
            }
        } else if let fileURL {
            url = fileURL
        } else {
            return nil
        }

        fileURL = nil
        closedDuration = 0
        self.openedAt = nil
        isRecording = false
        isPaused = false
        pauseCause = nil
        interruptions?.cancel()
        interruptions = nil
        activity.end()
        level = 0

        // La session est relâchée pour rendre la main aux autres apps audio ;
        // un échec ici n'invalide pas l'enregistrement déjà capturé.
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)

        defer { try? FileManager.default.removeItem(at: url) }

        let data = try Data(contentsOf: url)
        guard !data.isEmpty else { throw RecordingError.emptyRecording }
        keptIn?.discard()
        keptIn = nil

        return RecordedAudio(
            data: data,
            filename: url.lastPathComponent,
            mimeType: "audio/mp4",
            // La durée **du fichier**, pauses déduites : c'est elle que le
            // serveur retrouvera en le relisant.
            duration: duration,
            recordedAt: openedAt
        )
    }

    /// Abandonne l'enregistrement en cours sans rien conserver.
    public func cancel() {
        let hadASession = recorder != nil
        recorder?.stop()
        stopMetering()
        if let fileURL { try? FileManager.default.removeItem(at: fileURL) }
        keptIn?.discard()
        keptIn = nil
        closedDuration = 0
        recorder = nil
        fileURL = nil
        openedAt = nil
        isRecording = false
        isPaused = false
        pauseCause = nil
        interruptions?.cancel()
        interruptions = nil
        activity.end()
        level = 0
        elapsed = 0
        // Comme ``stop()`` : la session rendue, et la musique des autres apps
        // avec. Elle est atténuée depuis ``start()`` (`.duckOthers`) et rien
        // ne la relevait ici — un vocal jeté laissait le podcast en sourdine.
        if hadASession {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    #if DEBUG
        /// **Ouvre un vocal sans micro.** Absente de l'app livrée.
        ///
        /// Les tests du cycle de vie de l'écran en ont besoin : ce qui se perd
        /// ou se garde en quittant la conversation ne dépend que de ces deux
        /// états, mais les atteindre par ``start()`` demanderait le micro — et
        /// le ferait demander à qui lance les tests.
        public func openWithoutMicrophone(elapsed: TimeInterval = 0) {
            isRecording = true
            isPaused = false
            level = 0
            self.elapsed = elapsed
        }
    #endif

    private func startMetering() {
        meterTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(50))
                guard let self, let recorder = self.recorder else { return }

                recorder.updateMeters()
                self.level = Self.normalize(decibels: recorder.averagePower(forChannel: 0))
                self.refreshElapsed()
                // L'îlot se nourrit du même relevé que la frise de l'écran,
                // mais il n'en garde qu'un sur cinq — voir
                // ``RecordingActivity/refreshInterval``.
                self.activity.sample(level: self.level, elapsed: self.elapsed)
            }
        }
    }

    private func stopMetering() {
        meterTask?.cancel()
        meterTask = nil
    }

    /// `averagePower` va de -160 dB (silence) à 0 dB (saturation). En dessous de
    /// -50 dB il n'y a rien d'audible : on écrase cette plage pour que la
    /// waveform réagisse à la voix, pas au bruit de fond.
    ///
    /// `nonisolated` : une fonction pure, que ``VoiceLevels`` appelle hors de
    /// l'acteur principal en relisant un fichier.
    nonisolated static func normalize(decibels: Float) -> Double {
        let floor: Float = -50
        guard decibels.isFinite else { return 0 }
        guard decibels > floor else { return 0 }
        return Double(min((decibels - floor) / -floor, 1))
    }
}
