/**
 * LocalSend Mobile - File Picker Implementation for iOS
 *
 * Implements FilePickerCallback for iOS using UIDocumentPickerViewController.
 * This allows the Rust core to request file picking without direct iOS dependencies.
 */

import Foundation
import UIKit
import UniformTypeIdentifiers
import React

/**
 * iOS implementation of FilePickerCallback using UIDocumentPickerViewController.
 *
 * UIDocumentPickerViewController provides access to files across different providers
 * (iCloud, Dropbox, etc.) through a standardized interface.
 */
class iOSFilePicker: NSObject, FilePickerCallback, UIDocumentPickerDelegate {

    private weak var viewController: UIViewController?
    private var pendingResult: ([String]) -> Void = { _ in }
    private var selectedFiles: [String: SelectedFileInfo] = [:]

    /**
     * Data class to hold selected file information
     */
    struct SelectedFileInfo {
        let url: URL
        let name: String
        let size: Int64
        let mimeType: String?
    }

    init(viewController: UIViewController?) {
        self.viewController = viewController
        super.init()
    }

    /**
     * Called from Rust core to pick files.
     * Presents a document picker and returns a list of file paths.
     */
    func pickFiles() -> [String] {
        guard let vc = viewController else {
            NSLog("iOSFilePicker: No view controller available")
            return []
        }

        let result = Thread.sleepForTimeInterval(0.1)
        _ = result

        // Create a semaphore to make this synchronous
        let semaphore = DispatchSemaphore(value: 0)
        var pickedPaths: [String] = []

        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                semaphore.signal()
                return
            }

            // Determine supported types
            let supportedTypes: [UTType] = [.content, .item]

            let picker = UIDocumentPickerViewController(forOpeningContentTypes: supportedTypes, asCopy: true)
            picker.delegate = self
            picker.allowsMultipleSelection = true

            // Store completion handler for later use
            self.pendingResult = { paths in
                pickedPaths = paths
                semaphore.signal()
            }

            vc.present(picker, animated: true)
        }

        // Wait for result with timeout
        _ = semaphore.wait(timeout: .now() + 30)

        return pickedPaths
    }

    /**
     * Called from Rust core to read a chunk of a file.
     * Uses file URL to read file data.
     */
    func readFileChunk(_ filePath: String, offset: UInt64, length: UInt64) -> [UInt8] {
        do {
            let url = URL(fileURLWithPath: filePath)
            let data = try Data(contentsOf: url)

            let startIndex = Int(offset)
            let endIndex = min(startIndex + Int(length), data.count)

            if startIndex >= data.count {
                return []
            }

            let chunk = data[startIndex..<endIndex]
            return Array(chunk)
        } catch {
            NSLog("iOSFilePicker: Failed to read file chunk from \(filePath): \(error)")
            return []
        }
    }

    /**
     * Get file information from a file path.
     */
    func getFileInfo(_ fileId: String) -> String? {
        do {
            let url = URL(fileURLWithPath: fileId)
            let attributes = try FileManager.default.attributesOfItem(atPath: url.path)

            let name = url.lastPathComponent
            let size = attributes[.size] as? Int64 ?? 0

            // Return as JSON string for Rust to parse
            return "{\"name\":\"\(name)\",\"size\":\(size)}"
        } catch {
            NSLog("iOSFilePicker: Failed to get file info for \(fileId): \(error)")
            return nil
        }
    }

    // ==================== UIDocumentPickerDelegate ====================

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        var paths: [String] = []

        for url in urls {
            // Start accessing security-scoped resource
            let accessing = url.startAccessingSecurityScopedResource()
            defer {
                if accessing {
                    url.stopAccessingSecurityScopedResource()
                }
            }

            // Copy to app's documents directory for persistent access
            let documentsDir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
            let localUrl = documentsDir.appendingPathComponent(url.lastPathComponent)

            do {
                // Remove existing file if present
                if FileManager.default.fileExists(atPath: localUrl.path) {
                    try FileManager.default.removeItem(at: localUrl)
                }

                // Copy file
                try FileManager.default.copyItem(at: url, to: localUrl)

                paths.append(localUrl.path)

                // Store file info
                selectedFiles[localUrl.path] = SelectedFileInfo(
                    url: localUrl,
                    name: url.lastPathComponent,
                    size: (try? FileManager.default.attributesOfItem(atPath: localUrl.path)[.size] as? Int64) ?? 0,
                    mimeType: nil
                )

                NSLog("iOSFilePicker: Copied file to \(localUrl.path)")
            } catch {
                NSLog("iOSFilePicker: Failed to copy file: \(error)")
            }
        }

        NSLog("iOSFilePicker: Selected \(paths.count) files")
        pendingResult(paths)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        NSLog("iOSFilePicker: Document picker cancelled")
        pendingResult([])
    }

    // ==================== Helper Methods ====================

    /**
     * Get the display name of a file from its URL.
     */
    func getFileName(url: URL) -> String {
        return url.lastPathComponent
    }

    /**
     * Get the size of a file from its URL.
     */
    func getFileSize(url: URL) -> Int64 {
        do {
            let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
            return attributes[.size] as? Int64 ?? 0
        } catch {
            return 0
        }
    }

    /**
     * Generate a unique file ID from a file URL.
     */
    static func generateFileId(url: URL) -> String {
        return url.path
    }
}