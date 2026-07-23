import UIKit
import Capacitor
import AVFoundation
import CryptoKit
import MediaPlayer
import UniformTypeIdentifiers

private enum AuralisAudioSession {
    static func configure() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .default, options: [.allowAirPlay])
        try session.setActive(true)
    }
}

@objc(AuralisNativePlugin)
public class AuralisNativePlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    public let identifier = "AuralisNativePlugin"
    public let jsName = "AuralisNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configureAudio", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickMedia", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteMedia", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resolveMedia", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateNowPlaying", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updatePlayback", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearNowPlaying", returnType: CAPPluginReturnPromise),
    ]

    private var pendingPickerCall: CAPPluginCall?
    private var pendingLibraryScope = "guest"

    override public func load() {
        try? AuralisAudioSession.configure()
        configureRemoteCommands()
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc func configureAudio(_ call: CAPPluginCall) {
        do {
            try AuralisAudioSession.configure()
            call.resolve()
        } catch {
            call.reject("Не удалось включить фоновое аудио", nil, error)
        }
    }

    @objc func pickMedia(_ call: CAPPluginCall) {
        guard pendingPickerCall == nil else {
            call.reject("Диалог выбора файлов уже открыт")
            return
        }

        pendingPickerCall = call
        pendingLibraryScope = call.getString("scope") ?? "guest"
        bridge?.saveCall(call)

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let picker = UIDocumentPickerViewController(
                forOpeningContentTypes: [.audio, .movie, .video, .data],
                asCopy: false
            )
            picker.allowsMultipleSelection = true
            picker.shouldShowFileExtensions = true
            picker.delegate = self
            self.bridge?.viewController?.present(picker, animated: true)
        }
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishPicker(["items": [], "failed": []])
    }

    public func documentPicker(
        _ controller: UIDocumentPickerViewController,
        didPickDocumentsAt urls: [URL]
    ) {
        let scope = pendingLibraryScope
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self else { return }
            var items: [JSObject] = []
            var failed: [JSObject] = []

            for sourceURL in urls {
                do {
                    items.append(try self.importMediaFile(sourceURL, scope: scope))
                } catch {
                    failed.append([
                        "name": sourceURL.lastPathComponent,
                        "reason": error.localizedDescription,
                    ])
                }
            }

            self.finishPicker(["items": items, "failed": failed])
        }
    }

    @objc func resolveMedia(_ call: CAPPluginCall) {
        guard let reference = call.getString("uri") else {
            call.reject("Не указан локальный файл")
            return
        }

        do {
            let target = try mediaURL(for: reference)
            guard FileManager.default.fileExists(atPath: target.path) else {
                call.reject("Локальный файл больше недоступен")
                return
            }
            call.resolve(["uri": target.absoluteString])
        } catch {
            call.reject("Не удалось открыть локальный файл", nil, error)
        }
    }

    @objc func deleteMedia(_ call: CAPPluginCall) {
        guard let reference = call.getString("uri") else {
            call.reject("Не указан локальный файл")
            return
        }

        do {
            let target = try mediaURL(for: reference)
            if FileManager.default.fileExists(atPath: target.path) {
                try FileManager.default.removeItem(at: target)
            }
            call.resolve()
        } catch {
            call.reject("Не удалось удалить локальный файл", nil, error)
        }
    }

    @objc func updateNowPlaying(_ call: CAPPluginCall) {
        var info = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        info[MPMediaItemPropertyTitle] = call.getString("title") ?? "Auralis"
        info[MPMediaItemPropertyArtist] = call.getString("artist") ?? ""
        info[MPMediaItemPropertyAlbumTitle] = call.getString("album") ?? ""

        if let duration = call.getDouble("duration"), duration.isFinite, duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = duration
        }

        if let artwork = call.getString("artwork"),
           let comma = artwork.firstIndex(of: ","),
           let data = Data(base64Encoded: String(artwork[artwork.index(after: comma)...])),
           let image = UIImage(data: data) {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        } else {
            info.removeValue(forKey: MPMediaItemPropertyArtwork)
        }

        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        call.resolve()
    }

    @objc func updatePlayback(_ call: CAPPluginCall) {
        var info = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        let isPlaying = call.getBool("isPlaying") ?? false
        let position = max(0, call.getDouble("position") ?? 0)

        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = position
        info[MPNowPlayingInfoPropertyPlaybackRate] = isPlaying ? 1.0 : 0.0
        if let duration = call.getDouble("duration"), duration.isFinite, duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = duration
        }

        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
        MPNowPlayingInfoCenter.default().playbackState = isPlaying ? .playing : .paused
        call.resolve()
    }

    @objc func clearNowPlaying(_ call: CAPPluginCall) {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        MPNowPlayingInfoCenter.default().playbackState = .stopped
        call.resolve()
    }

    private func finishPicker(_ payload: JSObject) {
        DispatchQueue.main.async { [weak self] in
            guard let self, let call = self.pendingPickerCall else { return }
            call.resolve(payload)
            self.bridge?.releaseCall(call)
            self.pendingPickerCall = nil
            self.pendingLibraryScope = "guest"
        }
    }

    private func importMediaFile(_ sourceURL: URL, scope: String) throws -> JSObject {
        let hasSecurityAccess = sourceURL.startAccessingSecurityScopedResource()
        defer {
            if hasSecurityAccess {
                sourceURL.stopAccessingSecurityScopedResource()
            }
        }

        let resourceValues = try sourceURL.resourceValues(
            forKeys: [.fileSizeKey, .contentModificationDateKey, .nameKey]
        )
        let originalName = resourceValues.name ?? sourceURL.lastPathComponent
        let fileSize = resourceValues.fileSize ?? 0
        let modifiedAt = resourceValues.contentModificationDate?.timeIntervalSince1970 ?? 0
        let fingerprint = sha256Prefix("\(originalName):\(fileSize):\(modifiedAt)", length: 24)
        let scopeKey = sha256Prefix(scope, length: 16)
        let fileExtension = sourceURL.pathExtension.lowercased()
        let storedName = fileExtension.isEmpty ? fingerprint : "\(fingerprint).\(fileExtension)"
        let destinationDirectory = try mediaRootDirectory()
            .appendingPathComponent(scopeKey, isDirectory: true)
        try FileManager.default.createDirectory(
            at: destinationDirectory,
            withIntermediateDirectories: true
        )
        let destinationURL = destinationDirectory.appendingPathComponent(storedName)
        let relativeReference = "\(scopeKey)/\(storedName)"

        if !FileManager.default.fileExists(atPath: destinationURL.path) {
            try coordinatedCopy(from: sourceURL, to: destinationURL)
        }

        let asset = AVURLAsset(url: destinationURL)
        guard !asset.tracks(withMediaType: .audio).isEmpty else {
            try? FileManager.default.removeItem(at: destinationURL)
            throw NSError(
                domain: "Auralis",
                code: 2,
                userInfo: [NSLocalizedDescriptionKey: "В файле нет поддерживаемой аудиодорожки"]
            )
        }

        let metadata = asset.commonMetadata
        let title = metadataValue(.commonIdentifierTitle, from: metadata)
            ?? sourceURL.deletingPathExtension().lastPathComponent
        let artist = metadataValue(.commonIdentifierArtist, from: metadata)
            ?? "Неизвестный исполнитель"
        let album = metadataValue(.commonIdentifierAlbumName, from: metadata)
            ?? "Без альбома"
        let genre = metadataValue(.commonIdentifierType, from: metadata)
            ?? "Без жанра"
        let durationValue = CMTimeGetSeconds(asset.duration)
        let duration = durationValue.isFinite && durationValue > 0 ? durationValue : 0
        let contentType = UTType(filenameExtension: fileExtension)
        let artwork = artworkDataURL(from: metadata)

        var result: JSObject = [
            "fingerprint": "local:\(fingerprint)",
            "uri": relativeReference,
            "fileName": originalName,
            "fileSize": fileSize,
            "mimeType": contentType?.preferredMIMEType ?? "application/octet-stream",
            "title": title,
            "artist": artist,
            "album": album,
            "genre": genre,
            "duration": duration,
        ]
        if let artwork {
            result["cover"] = artwork
        }
        return result
    }

    private func mediaURL(for reference: String) throws -> URL {
        let mediaRoot = try mediaRootDirectory().standardizedFileURL
        let relativeReference: String

        if let fileURL = URL(string: reference), fileURL.isFileURL {
            let marker = "/AuralisMedia/"
            guard let markerRange = fileURL.path.range(of: marker) else {
                throw invalidMediaReference()
            }
            relativeReference = String(fileURL.path[markerRange.upperBound...])
        } else {
            relativeReference = reference.removingPercentEncoding ?? reference
        }

        guard !relativeReference.isEmpty, !relativeReference.hasPrefix("/") else {
            throw invalidMediaReference()
        }

        let target = mediaRoot
            .appendingPathComponent(relativeReference)
            .standardizedFileURL
        guard target.path.hasPrefix(mediaRoot.path + "/") else {
            throw invalidMediaReference()
        }
        return target
    }

    private func invalidMediaReference() -> NSError {
        NSError(
            domain: "Auralis",
            code: 3,
            userInfo: [NSLocalizedDescriptionKey: "Недопустимый путь локального файла"]
        )
    }

    private func mediaRootDirectory() throws -> URL {
        let root = try FileManager.default.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        ).appendingPathComponent("AuralisMedia", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        return root
    }

    private func coordinatedCopy(from sourceURL: URL, to destinationURL: URL) throws {
        let coordinator = NSFileCoordinator()
        var coordinationError: NSError?
        var copyError: Error?
        coordinator.coordinate(readingItemAt: sourceURL, options: [], error: &coordinationError) { coordinatedURL in
            do {
                try FileManager.default.copyItem(at: coordinatedURL, to: destinationURL)
            } catch {
                copyError = error
            }
        }
        if let coordinationError {
            throw coordinationError
        }
        if let copyError {
            throw copyError
        }
    }

    private func metadataValue(
        _ identifier: AVMetadataIdentifier,
        from metadata: [AVMetadataItem]
    ) -> String? {
        AVMetadataItem.metadataItems(
            from: metadata,
            filteredByIdentifier: identifier
        ).first?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func artworkDataURL(from metadata: [AVMetadataItem]) -> String? {
        guard let data = AVMetadataItem.metadataItems(
            from: metadata,
            filteredByIdentifier: .commonIdentifierArtwork
        ).first?.dataValue,
        let image = UIImage(data: data) else {
            return nil
        }

        let maxSide: CGFloat = 900
        let longestSide = max(image.size.width, image.size.height)
        let scale = longestSide > maxSide ? maxSide / longestSide : 1
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let renderer = UIGraphicsImageRenderer(size: size)
        let resized = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let compressed = resized.jpegData(compressionQuality: 0.84) else {
            return nil
        }
        return "data:image/jpeg;base64,\(compressed.base64EncodedString())"
    }

    private func sha256Prefix(_ value: String, length: Int) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return String(digest.map { String(format: "%02x", $0) }.joined().prefix(length))
    }

    private func configureRemoteCommands() {
        let commands = MPRemoteCommandCenter.shared()
        commands.playCommand.addTarget { [weak self] _ in
            self?.notifyListeners("remoteCommand", data: ["command": "play"])
            return .success
        }
        commands.pauseCommand.addTarget { [weak self] _ in
            self?.notifyListeners("remoteCommand", data: ["command": "pause"])
            return .success
        }
        commands.togglePlayPauseCommand.addTarget { [weak self] _ in
            self?.notifyListeners("remoteCommand", data: ["command": "toggle"])
            return .success
        }
        commands.previousTrackCommand.addTarget { [weak self] _ in
            self?.notifyListeners("remoteCommand", data: ["command": "previous"])
            return .success
        }
        commands.nextTrackCommand.addTarget { [weak self] _ in
            self?.notifyListeners("remoteCommand", data: ["command": "next"])
            return .success
        }
        commands.skipBackwardCommand.preferredIntervals = [10]
        commands.skipBackwardCommand.addTarget { [weak self] event in
            let interval = (event as? MPSkipIntervalCommandEvent)?.interval ?? 10
            self?.notifyListeners("remoteCommand", data: ["command": "seekBy", "offset": -interval])
            return .success
        }
        commands.skipForwardCommand.preferredIntervals = [10]
        commands.skipForwardCommand.addTarget { [weak self] event in
            let interval = (event as? MPSkipIntervalCommandEvent)?.interval ?? 10
            self?.notifyListeners("remoteCommand", data: ["command": "seekBy", "offset": interval])
            return .success
        }
        commands.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let positionEvent = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            self?.notifyListeners(
                "remoteCommand",
                data: ["command": "seekTo", "position": positionEvent.positionTime]
            )
            return .success
        }
    }

    @objc private func handleAudioInterruption(_ notification: Notification) {
        guard let rawType = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: rawType) else {
            return
        }
        if type == .began {
            notifyListeners("remoteCommand", data: ["command": "pause"])
        }
    }
}

@objc(AuralisViewController)
public class AuralisViewController: CAPBridgeViewController {
    override public func capacitorDidLoad() {
        bridge?.registerPluginInstance(AuralisNativePlugin())
    }

    override public var preferredStatusBarStyle: UIStatusBarStyle {
        .lightContent
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        try? AuralisAudioSession.configure()
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
