import UIKit
import WebKit

/// Vỏ iPhone của trang: mở trang toàn màn hình, chọn file, chụp ảnh, tải file về, vuốt để quay lại.
final class WebController: UIViewController {
    private let main = UIColor(red: 37 / 255, green: 99 / 255, blue: 196 / 255, alpha: 1)
    private var web: WKWebView!
    private let note = UILabel()
    private var asking = false
    private var saving: [ObjectIdentifier: URL] = [:]
    private var active: [ObjectIdentifier: WKDownload] = [:]

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = main
        let c = WKWebViewConfiguration()
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        c.applicationNameForUserAgent = "Version/17.0 Mobile/15E148 Safari/604.1 FixNhanhApp/\(version)"
        c.allowsInlineMediaPlayback = true
        web = WKWebView(frame: .zero, configuration: c)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)

        note.backgroundColor = UIColor.black.withAlphaComponent(0.8)
        note.textColor = .white
        note.font = .preferredFont(forTextStyle: .subheadline)
        note.textAlignment = .center
        note.numberOfLines = 0
        note.layer.cornerRadius = 12
        note.clipsToBounds = true
        note.alpha = 0
        note.isUserInteractionEnabled = false
        note.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(note)

        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor), web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            note.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 24), note.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -24),
            note.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -24), note.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if web.url == nil && !asking { open() }
    }

    private func open() {
        if let u = URL(string: Site.saved), u.host != nil { web.load(URLRequest(url: u)) } else { askServer(nil) }
    }

    // MARK: Địa chỉ trang

    private func askServer(_ problem: String?) {
        if asking || presentedViewController != nil { return }
        asking = true
        let a = UIAlertController(title: "Địa chỉ trang", message: problem.map { $0 + " Kiểm tra mạng hoặc sửa địa chỉ." } ?? "Nhập địa chỉ bạn vẫn dùng để mở trang.", preferredStyle: .alert)
        a.addTextField { f in
            f.text = Site.saved
            f.placeholder = "https://ten-mien-cua-ban"
            f.keyboardType = .URL
            f.autocapitalizationType = .none
            f.autocorrectionType = .no
        }
        a.addAction(UIAlertAction(title: "Mở", style: .default) { [weak self, weak a] _ in
            guard let self = self else { return }
            self.asking = false
            guard let url = Site.clean(a?.textFields?.first?.text ?? "") else {
                DispatchQueue.main.async { self.askServer("Địa chỉ chưa đúng. Ngoài Internet phải bắt đầu bằng https://.") }
                return
            }
            Site.saved = url
            self.open()
        })
        present(a, animated: true)
    }

    private func failed(_ error: Error) {
        let e = error as NSError
        // Bị huỷ vì chuyển sang tải file hoặc mở trang khác thì không phải lỗi mạng.
        if e.code == NSURLErrorCancelled || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
        askServer("Không kết nối được tới \(URL(string: Site.saved)?.host ?? "trang").")
    }

    private func openOutside(_ url: URL) {
        // Chỉ cho mở liên kết web, thư và số điện thoại.
        guard ["https", "http", "mailto", "tel"].contains(url.scheme?.lowercased() ?? "") else { return }
        UIApplication.shared.open(url)
    }

    private func say(_ text: String) {
        note.text = text
        UIView.animate(withDuration: 0.2) { self.note.alpha = 1 }
        NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(hush), object: nil)
        perform(#selector(hush), with: nil, afterDelay: 3)
    }

    @objc private func hush() { UIView.animate(withDuration: 0.3) { self.note.alpha = 0 } }

    private func track(_ d: WKDownload) {
        d.delegate = self
        active[ObjectIdentifier(d)] = d
    }
}

// MARK: - Mở trang
extension WebController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        guard let frame = action.targetFrame, frame.isMainFrame else { return decisionHandler(.allow) } // cửa sổ mới do createWebViewWith xử lý
        if Site.same(url) || url.scheme == "about" || url.scheme == "blob" { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        openOutside(url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let attached = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
        decisionHandler(response.isForMainFrame && (attached || !response.canShowMIMEType) ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { track(download) }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { track(download) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    /// iOS tắt trang chạy nền khi thiếu bộ nhớ, để lại màn hình trắng.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }
}

// MARK: - Hộp thoại và cửa sổ mới
extension WebController: WKUIDelegate {
    /// Liên kết mở tab mới: file của trang thì tải về, còn lại mở bằng Safari.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        if !Site.same(url) {
            openOutside(url)
        } else if url.path.hasPrefix("/api/") {
            webView.startDownload(using: action.request) { [weak self] d in self?.track(d) }
        } else {
            webView.load(action.request)
        }
        return nil
    }

    private func panel(_ text: String, cancel: Bool, done: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { return done(false) }
        let a = UIAlertController(title: nil, message: text, preferredStyle: .alert)
        if cancel { a.addAction(UIAlertAction(title: "Huỷ", style: .cancel) { _ in done(false) }) }
        a.addAction(UIAlertAction(title: "Đồng ý", style: .default) { _ in done(true) })
        present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        panel(message, cancel: false) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        panel(message, cancel: true, done: completionHandler)
    }
}

// MARK: - Tải file về
extension WebController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        if let code = (response as? HTTPURLResponse)?.statusCode, code >= 400 {
            active[ObjectIdentifier(download)] = nil
            say("Máy chủ không cho tải file này (\(code)).")
            return completionHandler(nil)
        }
        let to = Site.free(suggestedFilename, in: FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0])
        saving[ObjectIdentifier(download)] = to
        say("Đang tải \(to.lastPathComponent)")
        completionHandler(to)
    }

    func downloadDidFinish(_ download: WKDownload) {
        active[ObjectIdentifier(download)] = nil
        guard let file = saving.removeValue(forKey: ObjectIdentifier(download)) else { return }
        guard presentedViewController == nil else { return say("Đã lưu \(file.lastPathComponent) vào ứng dụng Tệp.") }
        let s = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        s.popoverPresentationController?.sourceView = view
        s.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 40, width: 1, height: 1)
        present(s, animated: true)
        say("Đã lưu \(file.lastPathComponent) vào ứng dụng Tệp.")
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        active[ObjectIdentifier(download)] = nil
        guard let file = saving.removeValue(forKey: ObjectIdentifier(download)) else { return }
        try? FileManager.default.removeItem(at: file)
        say("Tải \(file.lastPathComponent) bị lỗi. Kiểm tra mạng rồi bấm tải lại.")
    }
}
