/**
 * LocalSend Mobile - UniFFI iOS Integration
 *
 * This module provides the Swift interface between React Native and the Rust core
 * via UniFFI-generated bindings.
 */

import Foundation
import UIKit
import Network
import React

// MARK: - Constants

private let EVENT_NAME = "LocalSendCoreEvent"
private let DEFAULT_HTTP_PORT: UInt16 = 53317
private let DEFAULT_DISCOVERY_PORT: UInt16 = 53318
private let DEFAULT_CHUNK_SIZE: UInt64 = 8192
private let DEFAULT_TRANSFER_TIMEOUT_MS: UInt64 = 300000
private let DEFAULT_BROADCAST_INTERVAL_MS: UInt64 = 5000
private let DEFAULT_PEER_TIMEOUT_MS: UInt64 = 15000
private let DEFAULT_MAX_HISTORY_COUNT: UInt32 = 100

// MARK: - Platform Capabilities Implementation

/**
 * Implementation of PlatformCapabilities protocol
 * Provides iOS-specific platform information to the Rust core
 */
class iOSPlatformCapabilities: PlatformCapabilities {
    private let documentDirectory: URL
    private let appSupportDirectory: URL

    init() {
        self.documentDirectory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        self.appSupportDirectory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    }

    func getDownloadDir() -> String {
        // Use Documents directory for downloads on iOS
        let downloadDir = documentDirectory.appendingPathComponent("Downloads")
        // Ensure directory exists
        try? FileManager.default.createDirectory(at: downloadDir, withIntermediateDirectories: true)
        return downloadDir.path
    }

    func getAppDataDir() -> String {
        // Ensure directory exists
        try? FileManager.default.createDirectory(at: appSupportDirectory, withIntermediateDirectories: true)
        return appSupportDirectory.path
    }

    func getDeviceId() -> String {
        // Use identifierForVendor as device identifier
        if let vendorId = UIDevice.current.identifierForVendor?.uuidString {
            return vendorId
        }
        // Fallback to a generated UUID stored in UserDefaults
        let key = "localsend_device_id"
        if let storedId = UserDefaults.standard.string(forKey: key) {
            return storedId
        }
        let newId = UUID().uuidString
        UserDefaults.standard.set(newId, forKey: key)
        return newId
    }

    func getDeviceName() -> String {
        return UIDevice.current.name
    }

    func getLocalIp() -> String {
        return getWiFiAddress() ?? "0.0.0.0"
    }

    /**
     * Get the local WiFi IP address
     */
    private func getWiFiAddress() -> String? {
        var address: String?

        // Get list of all interfaces
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0 else { return nil }
        guard let firstAddr = ifaddr else { return nil }

        // Iterate through interfaces
        for ptr in sequence(first: firstAddr, next: { $0.pointee.ifa_next }) {
            let interface = ptr.pointee

            // Check for IPv4 interface
            let addrFamily = interface.ifa_addr.pointee.sa_family
            if addrFamily == UInt8(AF_INET) {
                // Check interface name (en0 is WiFi on iOS)
                let name = String(cString: interface.ifa_name)
                if name == "en0" {
                    // Convert address to string
                    var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                    getnameinfo(interface.ifa_addr, socklen_t(interface.ifa_addr.pointee.sa_len),
                               &hostname, socklen_t(hostname.count),
                               nil, socklen_t(0), NI_NUMERICHOST)
                    address = String(cString: hostname)
                    break
                }
            }
        }

        freeifaddrs(ifaddr)
        return address
    }
}

// MARK: - Event Callback Implementation

/**
 * Implementation of EventCallback protocol
 * Receives events from Rust core and forwards them to React Native
 */
class ReactNativeEventCallback: EventCallback {
    private weak var bridge: RCTBridge?

    init(bridge: RCTBridge?) {
        self.bridge = bridge
    }

    func onEvent(eventJson: String) {
        // Events must be sent on the main thread
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            self.bridge?.eventDispatcher()?.sendAppEvent(
                withName: EVENT_NAME,
                body: ["event": eventJson]
            )
        }
    }
}

// MARK: - LocalSend Mobile Module

/**
 * Main React Native module for LocalSend on iOS
 * Wraps the UniFFI-generated LocalSendCore and exposes methods to JavaScript
 */
@objc(LocalSendMobile)
class LocalSendMobile: NSObject, RCTBridgeModule {
    static func moduleName() -> String! {
        return "LocalSendMobile"
    }

    static func requiresMainQueueSetup() -> Bool {
        return false
    }

    // MARK: - Properties

    private var core: LocalSendCore?
    private var capabilities: iOSPlatformCapabilities?
    private var eventCallback: ReactNativeEventCallback?
    private var filePicker: iOSFilePicker?
    private let queue = DispatchQueue(label: "com.localsend.mobile", qos: .userInitiated)

    // MARK: - Constants

    @objc func constantsToExport() -> [AnyHashable: Any]! {
        return [
            "EVENT_NAME": EVENT_NAME
        ]
    }

    // MARK: - Lifecycle

    deinit {
        if let core = core {
            core.shutdown()
        }
    }

    // MARK: - Initialization

    /**
     * Initialize the LocalSend core with device configuration
     */
    @objc func initialize(_ config: [String: Any]?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            guard let self = self else {
                reject("INIT_ERROR", "Module deallocated", nil)
                return
            }

            do {
                if self.core != nil {
                    DispatchQueue.main.async {
                        resolve(true)
                    }
                    return
                }

                self.capabilities = iOSPlatformCapabilities()
                self.eventCallback = ReactNativeEventCallback(bridge: self.bridge)

                // Initialize file picker with the root view controller
                DispatchQueue.main.sync {
                    if let rootVC = UIApplication.shared.windows.first?.rootViewController {
                        self.filePicker = iOSFilePicker(viewController: rootVC)
                    }
                }

                let coreConfig = CoreConfig(
                    deviceId: config?["deviceId"] as? String ?? self.capabilities!.getDeviceId(),
                    deviceName: config?["deviceName"] as? String ?? self.capabilities!.getDeviceName(),
                    httpPort: self.parseUInt16(config?["httpPort"]) ?? DEFAULT_HTTP_PORT,
                    discoveryPort: self.parseUInt16(config?["discoveryPort"]) ?? DEFAULT_DISCOVERY_PORT,
                    chunkSize: self.parseUInt64(config?["chunkSize"]) ?? DEFAULT_CHUNK_SIZE,
                    transferTimeoutMs: self.parseUInt64(config?["transferTimeoutMs"]) ?? DEFAULT_TRANSFER_TIMEOUT_MS,
                    receivedDirName: config?["receivedDirName"] as? String ?? "LocalSend",
                    maxHistoryCount: self.parseUInt32(config?["maxHistoryCount"]) ?? DEFAULT_MAX_HISTORY_COUNT,
                    broadcastIntervalMs: self.parseUInt64(config?["broadcastIntervalMs"]) ?? DEFAULT_BROADCAST_INTERVAL_MS,
                    peerTimeoutMs: self.parseUInt64(config?["peerTimeoutMs"]) ?? DEFAULT_PEER_TIMEOUT_MS
                )

                self.core = LocalSendCore.newWithCallbacks(
                    config: coreConfig,
                    capabilities: self.capabilities!,
                    eventCallback: self.eventCallback!
                )

                // Set file picker callback on the core
                self.core?.setFilePicker(self.filePicker)

                self.core?.initialize()

                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to initialize core: \(error)")
                DispatchQueue.main.async {
                    reject("INIT_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Shutdown the LocalSend core
     */
    @objc func shutdown(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            guard let self = self else {
                reject("SHUTDOWN_ERROR", "Module deallocated", nil)
                return
            }

            do {
                self.core?.shutdown()
                self.core = nil
                self.capabilities = nil
                self.eventCallback = nil

                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to shutdown core: \(error)")
                DispatchQueue.main.async {
                    reject("SHUTDOWN_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    // MARK: - Discovery Methods

    /**
     * Start device discovery service
     */
    @objc func startDiscovery(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.discovery().start()
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to start discovery: \(error)")
                DispatchQueue.main.async {
                    reject("DISCOVERY_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Stop device discovery service
     */
    @objc func stopDiscovery(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.discovery().stop()
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to stop discovery: \(error)")
                DispatchQueue.main.async {
                    reject("DISCOVERY_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Get list of discovered peers
     */
    @objc func getPeers(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                let peers = try self?.core?.discovery().getPeers() ?? []
                let result = peers.map { $0.toDictionary() }
                DispatchQueue.main.async {
                    resolve(result)
                }
            } catch {
                print("[LocalSendMobile] Failed to get peers: \(error)")
                DispatchQueue.main.async {
                    reject("DISCOVERY_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Get local device information
     */
    @objc func getLocalDevice(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                guard let device = try self?.core?.discovery().getLocalDevice() else {
                    DispatchQueue.main.async {
                        reject("DISCOVERY_ERROR", "Failed to get local device", nil)
                    }
                    return
                }
                DispatchQueue.main.async {
                    resolve(device.toDictionary())
                }
            } catch {
                print("[LocalSendMobile] Failed to get local device: \(error)")
                DispatchQueue.main.async {
                    reject("DISCOVERY_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Ping a specific peer
     */
    @objc func pingPeer(_ peerMap: [String: Any], resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                let peer = try PeerDevice(dictionary: peerMap)
                let result = try self?.core?.discovery().pingPeer(peer: peer) ?? false
                DispatchQueue.main.async {
                    resolve(result)
                }
            } catch {
                print("[LocalSendMobile] Failed to ping peer: \(error)")
                DispatchQueue.main.async {
                    reject("DISCOVERY_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Clear all discovered peers
     */
    @objc func clearPeers(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.discovery().clearPeers()
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to clear peers: \(error)")
                DispatchQueue.main.async {
                    reject("DISCOVERY_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    // MARK: - Transfer Methods

    /**
     * Send files to a peer
     */
    @objc func sendFiles(_ peerMap: [String: Any], filesArray: [[String: Any]], resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                let peer = try PeerDevice(dictionary: peerMap)
                let files = try filesArray.map { try TransferFile(dictionary: $0) }
                let sessionId = try self?.core?.transfer().sendFiles(peer: peer, files: files) ?? ""
                DispatchQueue.main.async {
                    resolve(sessionId)
                }
            } catch {
                print("[LocalSendMobile] Failed to send files: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Cancel an ongoing transfer
     */
    @objc func cancelTransfer(_ sessionId: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.transfer().cancel(sessionId: sessionId)
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to cancel transfer: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Get all transfer sessions
     */
    @objc func getSessions(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                let sessions = try self?.core?.transfer().getAllSessions() ?? []
                let result = sessions.map { $0.toDictionary() }
                DispatchQueue.main.async {
                    resolve(result)
                }
            } catch {
                print("[LocalSendMobile] Failed to get sessions: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Get active transfer sessions
     */
    @objc func getActiveSessions(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                let sessions = try self?.core?.transfer().getActiveSessions() ?? []
                let result = sessions.map { $0.toDictionary() }
                DispatchQueue.main.async {
                    resolve(result)
                }
            } catch {
                print("[LocalSendMobile] Failed to get active sessions: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Get a specific session by ID
     */
    @objc func getSession(_ sessionId: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                guard let session = try self?.core?.transfer().getSession(id: sessionId) else {
                    DispatchQueue.main.async {
                        resolve(NSNull())
                    }
                    return
                }
                DispatchQueue.main.async {
                    resolve(session.toDictionary())
                }
            } catch {
                print("[LocalSendMobile] Failed to get session: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Accept an incoming transfer request
     */
    @objc func acceptRequest(_ requestId: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.transfer().acceptRequest(requestId: requestId)
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to accept request: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Reject an incoming transfer request
     */
    @objc func rejectRequest(_ requestId: String, reason: String?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.transfer().rejectRequest(requestId: requestId, reason: reason)
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to reject request: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Pause a transfer session
     */
    @objc func pauseTransfer(_ sessionId: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.transfer().pause(sessionId: sessionId)
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to pause transfer: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Resume a transfer session
     */
    @objc func resumeTransfer(_ sessionId: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.transfer().resume(sessionId: sessionId)
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to resume transfer: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Delete a transfer session
     */
    @objc func deleteSession(_ sessionId: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                try self?.core?.transfer().deleteSession(sessionId: sessionId)
                DispatchQueue.main.async {
                    resolve(true)
                }
            } catch {
                print("[LocalSendMobile] Failed to delete session: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    /**
     * Restore sessions from persistence
     */
    @objc func restoreSessions(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                let sessions = try self?.core?.transfer().restoreSessions() ?? []
                let result = sessions.map { $0.toDictionary() }
                DispatchQueue.main.async {
                    resolve(result)
                }
            } catch {
                print("[LocalSendMobile] Failed to restore sessions: \(error)")
                DispatchQueue.main.async {
                    reject("TRANSFER_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    // MARK: - Utility Methods

    /**
     * Get core configuration
     */
    @objc func getConfig(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        queue.async { [weak self] in
            do {
                guard let config = try self?.core?.getConfig() else {
                    DispatchQueue.main.async {
                        reject("CONFIG_ERROR", "Failed to get config", nil)
                    }
                    return
                }
                let result: [String: Any] = [
                    "deviceId": config.deviceId,
                    "deviceName": config.deviceName,
                    "httpPort": config.httpPort,
                    "discoveryPort": config.discoveryPort,
                    "chunkSize": config.chunkSize,
                    "transferTimeoutMs": config.transferTimeoutMs,
                    "receivedDirName": config.receivedDirName,
                    "maxHistoryCount": config.maxHistoryCount,
                    "broadcastIntervalMs": config.broadcastIntervalMs,
                    "peerTimeoutMs": config.peerTimeoutMs
                ]
                DispatchQueue.main.async {
                    resolve(result)
                }
            } catch {
                print("[LocalSendMobile] Failed to get config: \(error)")
                DispatchQueue.main.async {
                    reject("CONFIG_ERROR", error.localizedDescription, error)
                }
            }
        }
    }

    // MARK: - Helpers

    private func parseUInt16(_ value: Any?) -> UInt16? {
        if let intValue = value as? Int {
            return UInt16(intValue)
        }
        return nil
    }

    private func parseUInt32(_ value: Any?) -> UInt32? {
        if let intValue = value as? Int {
            return UInt32(intValue)
        }
        return nil
    }

    private func parseUInt64(_ value: Any?) -> UInt64? {
        if let doubleValue = value as? Double {
            return UInt64(doubleValue)
        }
        if let intValue = value as? Int {
            return UInt64(intValue)
        }
        return nil
    }
}

// MARK: - Type Extensions

extension PeerDevice {
    func toDictionary() -> [String: Any] {
        return [
            "id": id,
            "name": name,
            "platform": String(describing: platform),
            "host": host,
            "port": port,
            "lastSeen": lastSeen
        ]
    }

    init(dictionary: [String: Any]) throws {
        guard let id = dictionary["id"] as? String else {
            throw NSError(domain: "LocalSendMobile", code: 1, userInfo: [NSLocalizedDescriptionKey: "Peer id is required"])
        }
        self.id = id
        self.name = dictionary["name"] as? String ?? "Unknown"
        self.platform = Platform.android // Default, will be overridden
        self.host = dictionary["host"] as? String ?? "0.0.0.0"
        self.port = UInt16((dictionary["port"] as? Int) ?? 53317)
        self.lastSeen = (dictionary["lastSeen"] as? Int) ?? Int(Date().timeIntervalSince1970 * 1000)
    }
}

extension LocalDevice {
    func toDictionary() -> [String: Any] {
        return [
            "id": id,
            "name": name,
            "platform": String(describing: platform),
            "host": host,
            "port": port
        ]
    }
}

extension TransferFile {
    func toDictionary() -> [String: Any] {
        var dict: [String: Any] = [
            "id": id,
            "name": name,
            "size": size,
            "mimeType": mimeType
        ]
        if let path = path { dict["path"] = path }
        if let data = data { dict["data"] = data }
        if let checksum = checksum { dict["checksum"] = checksum }
        return dict
    }

    init(dictionary: [String: Any]) throws {
        self.id = dictionary["id"] as? String ?? UUID().uuidString
        self.name = dictionary["name"] as? String ?? "unnamed"
        self.size = UInt64((dictionary["size"] as? Double) ?? 0)
        self.mimeType = dictionary["mimeType"] as? String ?? "application/octet-stream"
        self.path = dictionary["path"] as? String
        self.data = dictionary["data"] as? String
        self.checksum = dictionary["checksum"] as? String
    }
}

extension TransferSession {
    func toDictionary() -> [String: Any] {
        var dict: [String: Any] = [
            "id": id,
            "files": files.map { $0.toDictionary() },
            "totalSize": totalSize,
            "transferredSize": transferredSize,
            "status": String(describing: status),
            "state": String(describing: state),
            "direction": String(describing: direction),
            "peer": peer.toDictionary(),
            "createdAt": createdAt,
            "updatedAt": updatedAt
        ]
        if let error = error { dict["error"] = error }
        return dict
    }
}
