import Foundation
import MemoBookRecording

/// Ce qu'on avait commencé à écrire dans la barre d'une conversation.
struct ComposerTextDraft: Codable, Sendable, Hashable {
    var text: String
    /// Posés quand le brouillon **corrige** un souvenir : relu sans eux, il
    /// partirait comme un message neuf, en double de la fiche.
    var editingEntryId: String?
    var editingOriginalText: String?
}

/// **Ce qui est dans la barre d'envoi et n'est pas parti** (T328) : le texte et
/// le vocal d'une conversation, gardés sur le disque.
///
/// Dans `Application Support` et non dans `Caches` : rien d'autre au monde ne
/// les a (`ios/CLAUDE.md`, § Hors ligne). Rangés **par compte et par voyage** :
/// deux co-voyageurs qui se passent un téléphone ne lisent pas le brouillon
/// l'un de l'autre, et le retrouvent chacun en se reconnectant.
///
/// Synchrone exprès : une fiche de quelques centaines d'octets, écrite dans
/// l'ordre des frappes. Par un acteur, deux écritures pourraient se croiser.
public struct ComposerDraftStore: Sendable {
    private let directory: URL

    init(directory: URL) {
        self.directory = directory
    }

    static func inLibrary(account: String?, tripId: String) -> ComposerDraftStore {
        let manager = FileManager.default
        let base = manager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? manager.temporaryDirectory
        return ComposerDraftStore(
            directory: base
                .appending(path: "ComposerDrafts")
                .appending(path: cacheFilenameDigest(account ?? "local"))
                .appending(path: cacheFilenameDigest(tripId))
        )
    }

    var voice: VoiceDraft { VoiceDraft(directory: directory.appending(path: "vocal")) }

    private var textURL: URL { directory.appending(path: "texte.json") }

    func text() -> ComposerTextDraft? {
        guard let data = try? Data(contentsOf: textURL) else { return nil }
        return try? JSONDecoder().decode(ComposerTextDraft.self, from: data)
    }

    /// Garde le brouillon, ou l'oublie quand il n'y a plus rien d'écrit.
    func save(_ draft: ComposerTextDraft) {
        guard !draft.text.isEmpty else {
            try? FileManager.default.removeItem(at: textURL)
            return
        }
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? JSONEncoder().encode(draft).write(
            to: textURL,
            options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
        )
    }
}
