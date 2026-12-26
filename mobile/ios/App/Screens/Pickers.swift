import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// Chọn ảnh và video. App chỉ nhận những mục được chọn, không cần quyền đọc cả thư viện.
struct PhotoPicker: UIViewControllerRepresentable {
    var start: () -> Void, done: ([URL], Int) -> Void
    @Environment(\.dismiss) var dismiss

    func makeCoordinator() -> Boss { Boss(self) }
    func makeUIViewController(context: Context) -> PHPickerViewController {
        var c = PHPickerConfiguration()
        c.selectionLimit = 0
        c.preferredAssetRepresentationMode = .current
        let v = PHPickerViewController(configuration: c)
        v.delegate = context.coordinator
        return v
    }
    func updateUIViewController(_ v: PHPickerViewController, context: Context) {}

    final class Boss: NSObject, PHPickerViewControllerDelegate {
        let box: PhotoPicker
        init(_ box: PhotoPicker) { self.box = box }
        func picker(_ p: PHPickerViewController, didFinishPicking l: [PHPickerResult]) {
            box.dismiss()
            if l.isEmpty { return }
            box.start()
            let done = box.done
            Task {
                var ok: [URL] = [], bad = 0
                for r in l { if let f = await Boss.copy(r.itemProvider) { ok.append(f) } else { bad += 1 } }
                let files = ok, failed = bad
                await MainActor.run { done(files, failed) }
            }
        }

        static func copy(_ p: NSItemProvider) async -> URL? {
            let ids = p.registeredTypeIdentifiers
            guard let id = ids.first(where: { UTType($0)?.conforms(to: .movie) == true }) ?? ids.first(where: { UTType($0)?.conforms(to: .image) == true }) ?? ids.first else { return nil }
            return await withCheckedContinuation { c in
                p.loadFileRepresentation(forTypeIdentifier: id) { u, _ in c.resume(returning: u.flatMap { try? Staging.copy($0) }) }
            }
        }
    }
}

/// Chụp ảnh hoặc quay video rồi gửi ngay.
struct CameraPicker: UIViewControllerRepresentable {
    var done: ([URL], Int) -> Void
    @Environment(\.dismiss) var dismiss

    func makeCoordinator() -> Boss { Boss(self) }
    func makeUIViewController(context: Context) -> UIImagePickerController {
        let v = UIImagePickerController()
        v.sourceType = .camera
        v.mediaTypes = [UTType.image.identifier, UTType.movie.identifier]
        v.videoQuality = .typeHigh
        v.delegate = context.coordinator
        return v
    }
    func updateUIViewController(_ v: UIImagePickerController, context: Context) {}

    final class Boss: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let box: CameraPicker
        init(_ box: CameraPicker) { self.box = box }
        func imagePickerControllerDidCancel(_ p: UIImagePickerController) { box.dismiss() }
        func imagePickerController(_ p: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.dateFormat = "yyyy-MM-dd HH.mm.ss"
            let name = f.string(from: Date())
            var file: URL?
            if let u = info[.mediaURL] as? URL { file = try? Staging.copy(u, name: "Video \(name).\(u.pathExtension)") } else if let i = info[.originalImage] as? UIImage, let d = i.jpegData(compressionQuality: 0.92), let to = try? Staging.spot("Ảnh \(name).jpg"), (try? d.write(to: to)) != nil { file = to }
            box.dismiss()
            box.done(file.map { [$0] } ?? [], file == nil ? 1 : 0)
        }
    }
}
