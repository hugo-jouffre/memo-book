import Foundation
import os

/// Une requête prête à partir sans l'app : son en-tête d'un côté, son corps de
/// l'autre, parce qu'iOS n'envoie en tâche de fond que **depuis un fichier**.
public struct PreparedUpload: Sendable {
    public let request: URLRequest
    public let body: Data

    public init(request: URLRequest, body: Data) {
        self.request = request
        self.body = body
    }
}

/// **Les envois qui continuent app fermée** (T328, Hugo, 09/12/2026).
///
/// iOS les fait partir lui-même, dès qu'il y a du réseau, app suspendue ou
/// tuée par le système ; il la réveille quand c'est fini. ⚠️ Une app balayée du
/// sélecteur **par la personne** perd ses tâches de fond : c'est la règle
/// d'iOS. Rien ne se perd pour autant, le tour est toujours dans la file du
/// disque et repart à l'ouverture.
///
/// Cette classe ne sait pas ce qu'elle porte : elle rend l'identifiant et la
/// réponse, et ``RecordingOutbox`` en tire la conséquence.
public final class BackgroundUploads: NSObject, URLSessionDataDelegate, Sendable {
    public enum Event: Sendable {
        /// Le serveur a répondu 2xx, et voici son corps.
        case arrived(id: String, body: Data)
        /// Tout ce qui avait réveillé l'app est passé : rendre la main à iOS.
        case finished
    }

    public static let identifier = "com.memobook.app.envois"

    /// **Une seule par app** : deux sessions du même identifiant se volent
    /// leurs réponses.
    public static let shared = BackgroundUploads()

    private struct State {
        var bodies: [Int: Data] = [:]
        var completion: (@Sendable () -> Void)?
    }

    public let events: AsyncStream<Event>
    private let continuation: AsyncStream<Event>.Continuation
    private let state = OSAllocatedUnfairLock(initialState: State())
    private let session = OSAllocatedUnfairLock<URLSession?>(initialState: nil)

    override private init() {
        (events, continuation) = AsyncStream.makeStream(of: Event.self)
        super.init()
    }

    /// Ouvre la session, et reçoit ce qui est arrivé pendant qu'on n'était pas
    /// là. À appeler au lancement.
    @discardableResult
    public func open() -> URLSession {
        session.withLock { current in
            if let current { return current }
            let configuration = URLSessionConfiguration.background(withIdentifier: Self.identifier)
            configuration.isDiscretionary = false
            configuration.sessionSendsLaunchEvents = true
            // Un à la fois : le fil se raconte dans l'ordre.
            configuration.httpMaximumConnectionsPerHost = 1
            let opened = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
            current = opened
            return opened
        }
    }

    /// iOS réveille l'app pour lui rendre ses réponses.
    public func handleEvents(completion: @escaping @Sendable () -> Void) {
        state.withLock { $0.completion = completion }
        open()
    }

    /// Les réponses sont rangées : iOS peut rendormir l'app.
    public func acknowledge() {
        let completion = state.withLock { state in
            defer { state.completion = nil }
            return state.completion
        }
        completion?()
    }

    public func send(_ upload: PreparedUpload, id: String) throws {
        let file = Self.file(for: id)
        try FileManager.default.createDirectory(at: Self.directory, withIntermediateDirectories: true)
        try upload.body.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])

        var request = upload.request
        request.httpBody = nil
        // Le serveur transcrit avant de répondre : soixante secondes suffisent
        // rarement à un vocal de quatre minutes.
        request.timeoutInterval = 300
        let task = open().uploadTask(with: request, fromFile: file)
        task.taskDescription = id
        task.resume()
    }

    /// Reprend la main : l'app est revenue, la file envoie elle-même. Le
    /// serveur reconnaît un renvoi à son identifiant.
    public func cancelAll() async {
        for task in await open().allTasks { task.cancel() }
        // Leurs corps s'en vont ici, et non quand chacune rend son annulation :
        // elle peut arriver après qu'un nouvel envoi a réécrit le même fichier.
        try? FileManager.default.removeItem(at: Self.directory)
    }

    // MARK: - Ce qu'iOS rapporte

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        state.withLock { $0.bodies[dataTask.taskIdentifier, default: Data()].append(data) }
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        let body = state.withLock { $0.bodies.removeValue(forKey: task.taskIdentifier) } ?? Data()
        guard let id = task.taskDescription else { return }

        // Tout ce qui n'est pas une arrivée laisse le tour dans la file : c'est
        // elle qui sait lire un refus, et le dire.
        let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
        if error == nil, (200..<300).contains(status) {
            continuation.yield(.arrived(id: id, body: body))
        }
        // Annulée : son fichier est déjà parti, voir ``cancelAll()``.
        if (error as? URLError)?.code != .cancelled {
            try? FileManager.default.removeItem(at: Self.file(for: id))
        }
    }

    public func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        continuation.yield(.finished)
    }

    // MARK: - Le disque

    private static var directory: URL {
        let manager = FileManager.default
        let base = manager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? manager.temporaryDirectory
        return base.appending(path: "BackgroundUploads")
    }

    private static func file(for id: String) -> URL { directory.appending(path: "\(id).body") }
}
