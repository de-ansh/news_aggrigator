# Clean Reader — local Medium capture

This optional Manifest V3 extension reads **only the visible article in your active tab, after you click Inspect**, and saves only after you confirm you have access. No background activity, cookie or password access, history, paywall bypass, third-party service, or publisher API. It works on Medium-hosted articles and Level Up Coding; covered publisher access is still required. The extension finds an explicitly advertised same-story Friend Link when available; it does not generate keys or follow unofficial mirrors.

Local preview only: `http://127.0.0.1:43181` must be running with the capture API. In Chrome, open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and select this folder. Open an article that you can read, click the extension, inspect, check the access confirmation, and select **Save & read**. If it detects a publisher restriction, it offers an explicit author free link if found; it refuses to save a preview as full text. Embeds become links, and only secure image/link URLs and safe text formatting are saved.

The extension is not automatically installed, and does not send anything to the VPS or use your production session. Remove it with Chrome's Extensions page when finished.
