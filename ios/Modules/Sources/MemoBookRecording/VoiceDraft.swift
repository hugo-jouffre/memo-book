import AudioToolbox
import AVFoundation
import Foundation

/// **Le vocal en cours, sur le disque** (T328, Hugo, 09/12/2026) : « un vocal
/// pas encore envoyé ne doit jamais être supprimé, même si l'app se ferme ou
/// si le téléphone s'éteint ».
///
/// Deux choses le perdaient. Il s'écrivait dans le dossier temporaire, que
/// personne ne relit au lancement ; et il s'écrivait en `.m4a`, dont la table
/// des paquets n'est posée qu'à la **fermeture** du fichier : une app tuée en
/// plein vocal laissait des octets que rien ne sait lire.
///
/// D'où l'ADTS (`.aac`) pendant la capture : chaque paquet porte son en-tête,
/// et un fichier coupé net se lit jusqu'à sa dernière trame entière. Le
/// serveur, lui, reçoit toujours un `.m4a` : ``VoiceDraftJoiner`` recopie les
/// paquets sans les réencoder.
///
/// Un vocal repris après une relance ouvre un **second morceau** : on
/// n'ajoute rien à un fichier dont on ne sait pas comment il s'est terminé.
public struct VoiceDraft: Sendable, Hashable {
    public let directory: URL

    public init(directory: URL) {
        self.directory = directory
    }

    private struct Card: Codable {
        let openedAt: Date
    }

    private var cardURL: URL { directory.appending(path: "vocal.json") }

    /// Les morceaux, dans l'ordre où ils ont été dits.
    var segments: [URL] {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "aac" }.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// L'instant où le vocal s'est ouvert — le jour raconté.
    var openedAt: Date? {
        guard let data = try? Data(contentsOf: cardURL) else { return nil }
        return try? JSONDecoder().decode(Card.self, from: data).openedAt
    }

    /// Prépare le dossier d'un vocal neuf.
    func open(at date: Date) throws {
        discard()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try JSONEncoder().encode(Card(openedAt: date)).write(
            to: cardURL,
            options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
        )
    }

    /// Le fichier du prochain morceau. Le rang s'écrit sur quatre chiffres :
    /// l'ordre des noms est l'ordre du récit.
    func nextSegment() throws -> URL {
        let last = segments.last.flatMap { Int($0.deletingPathExtension().lastPathComponent) } ?? 0
        let url = directory.appending(path: String(format: "%04d.aac", last + 1))
        // Créé d'avance, pour qu'il s'ouvre téléphone verrouillé : la capture
        // continue écran éteint (T323).
        FileManager.default.createFile(
            atPath: url.path(percentEncoded: false),
            contents: nil,
            attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]
        )
        return url
    }

    public func discard() {
        try? FileManager.default.removeItem(at: directory)
    }

    /// Ce que les morceaux contiennent, en secondes.
    var duration: TimeInterval {
        segments.reduce(0) { $0 + VoiceDraftJoiner.duration(of: $1) }
    }

    /// La forme d'onde des morceaux relus.
    public func levels() async -> [Double] {
        var all: [Double] = []
        for segment in segments { all += await VoiceLevels.read(from: segment) }
        return all
    }
}

/// Recolle les morceaux d'un vocal en un `.m4a`, **paquet par paquet** : pas de
/// réencodage, donc pas de perte, et quelques millisecondes de travail.
enum VoiceDraftJoiner {
    enum Failure: Error { case unreadable(OSStatus), empty }

    static func duration(of url: URL) -> TimeInterval {
        guard let file = open(url) else { return 0 }
        defer { AudioFileClose(file) }
        guard let format = format(of: file), format.mSampleRate > 0 else { return 0 }
        return Double(packetCount(of: file)) * Double(format.mFramesPerPacket) / format.mSampleRate
    }

    static func join(_ segments: [URL], into destination: URL) throws {
        var output: AudioFileID?
        var written: Int64 = 0
        defer { if let output { AudioFileClose(output) } }

        for segment in segments {
            // Un morceau vide (l'app est morte avant la première trame) n'empêche
            // pas les autres d'arriver.
            guard let input = open(segment) else { continue }
            defer { AudioFileClose(input) }
            guard var format = format(of: input) else { continue }
            let total = Int64(packetCount(of: input))
            guard total > 0 else { continue }

            if output == nil {
                var created: AudioFileID?
                try check(AudioFileCreateWithURL(
                    destination as CFURL, kAudioFileM4AType, &format, .eraseFile, &created
                ))
                output = created
                if let created { copyCookie(from: input, to: created) }
            }
            guard let output else { throw Failure.empty }

            var largest: UInt32 = 0
            var size = UInt32(MemoryLayout<UInt32>.size)
            try check(AudioFileGetProperty(input, kAudioFilePropertyPacketSizeUpperBound, &size, &largest))
            let batch: UInt32 = 256
            let capacity = max(largest, 1) * batch
            let buffer = UnsafeMutableRawPointer.allocate(byteCount: Int(capacity), alignment: 16)
            defer { buffer.deallocate() }
            var descriptions = [AudioStreamPacketDescription](
                repeating: AudioStreamPacketDescription(), count: Int(batch)
            )

            var position: Int64 = 0
            while position < total {
                var bytes = capacity
                var packets = batch
                let status = AudioFileReadPacketData(
                    input, false, &bytes, &descriptions, position, &packets, buffer
                )
                // La dernière trame d'un fichier coupé net est incomplète : on
                // garde tout ce qui la précède.
                guard status == noErr || status == kAudioFileEndOfFileError, packets > 0 else { break }
                var toWrite = packets
                try check(AudioFileWritePackets(output, false, bytes, descriptions, written, &toWrite, buffer))
                written += Int64(toWrite)
                position += Int64(packets)
            }
        }
        guard written > 0 else { throw Failure.empty }
    }

    private static func open(_ url: URL) -> AudioFileID? {
        var file: AudioFileID?
        let status = AudioFileOpenURL(url as CFURL, .readPermission, kAudioFileAAC_ADTSType, &file)
        return status == noErr ? file : nil
    }

    private static func format(of file: AudioFileID) -> AudioStreamBasicDescription? {
        var format = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        guard AudioFileGetProperty(file, kAudioFilePropertyDataFormat, &size, &format) == noErr else { return nil }
        return format
    }

    private static func packetCount(of file: AudioFileID) -> UInt64 {
        var count: UInt64 = 0
        var size = UInt32(MemoryLayout<UInt64>.size)
        guard AudioFileGetProperty(file, kAudioFilePropertyAudioDataPacketCount, &size, &count) == noErr else { return 0 }
        return count
    }

    private static func copyCookie(from input: AudioFileID, to output: AudioFileID) {
        var size: UInt32 = 0
        guard AudioFileGetPropertyInfo(input, kAudioFilePropertyMagicCookieData, &size, nil) == noErr, size > 0
        else { return }
        var cookie = [UInt8](repeating: 0, count: Int(size))
        guard AudioFileGetProperty(input, kAudioFilePropertyMagicCookieData, &size, &cookie) == noErr else { return }
        _ = AudioFileSetProperty(output, kAudioFilePropertyMagicCookieData, size, cookie)
    }

    private static func check(_ status: OSStatus) throws {
        guard status == noErr else { throw Failure.unreadable(status) }
    }
}
