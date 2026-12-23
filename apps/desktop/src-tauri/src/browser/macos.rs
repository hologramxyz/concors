//! A plain WKWebView, never a Tauri webview. Each tab owns a new nonpersistent
//! data store, with no scripts, message handlers or Concors schemes installed.

use super::{address, Scope, INVALID};
use block2::DynBlock;
use objc2::{
    define_class, msg_send,
    rc::Retained,
    runtime::{NSObject, NSObjectProtocol, ProtocolObject},
    DefinedClass, MainThreadMarker, MainThreadOnly,
};
use objc2_app_kit::NSView;
use objc2_foundation::{NSArray, NSError, NSPoint, NSRect, NSSize, NSString, NSURLRequest, NSURL};
use objc2_web_kit::{
    WKFrameInfo, WKMediaCaptureType, WKNavigation, WKNavigationAction, WKNavigationActionPolicy,
    WKNavigationDelegate, WKNavigationResponse, WKNavigationResponsePolicy, WKOpenPanelParameters,
    WKPermissionDecision, WKSecurityOrigin, WKUIDelegate, WKWebView, WKWebViewConfiguration,
    WKWebsiteDataStore,
};
use std::{cell::RefCell, collections::HashMap};

const LOAD_FAILED: &str = "The page could not load. Check the address and try again.";
const BLOCKED: &str =
    "This navigation is blocked. Open a new Browser tab to change preview origins.";

struct Policy {
    scope: Scope,
    // A provisional load may still have the previous document onscreen.
    committed: RefCell<Option<String>>,
    error: RefCell<Option<&'static str>>,
}

impl Policy {
    fn failed(&self, error: &NSError) {
        // A second navigation cancels the first.
        if error.code() != -999 {
            self.error.borrow_mut().get_or_insert(LOAD_FAILED);
        }
    }
}

fn absolute(url: Option<Retained<NSURL>>) -> Option<String> {
    url?.absoluteString().map(|s| s.to_string())
}

define_class!(
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "ConcorsBrowserDelegate"]
    #[ivars = Policy]
    struct Delegate;

    unsafe impl NSObjectProtocol for Delegate {}

    // SAFETY: these selectors and callback types match WebKit's main-thread
    // delegate protocols. Every decision is answered synchronously, once.
    unsafe impl WKNavigationDelegate for Delegate {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn action(
            &self,
            _view: &WKWebView,
            action: &WKNavigationAction,
            done: &DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            let frame = unsafe { action.targetFrame() };
            let allowed = frame.is_some()
                && !unsafe { action.shouldPerformDownload() }
                && absolute(unsafe { action.request() }.URL())
                    .is_some_and(|url| self.ivars().scope.permits(&url));
            if !allowed && frame.is_none_or(|frame| unsafe { frame.isMainFrame() }) {
                self.ivars().error.replace(Some(BLOCKED));
            }
            done.call((if allowed {
                WKNavigationActionPolicy::Allow
            } else {
                WKNavigationActionPolicy::Cancel
            },));
        }

        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn response(
            &self,
            _view: &WKWebView,
            response: &WKNavigationResponse,
            done: &DynBlock<dyn Fn(WKNavigationResponsePolicy)>,
        ) {
            let allowed = unsafe { response.canShowMIMEType() }
                && absolute(unsafe { response.response() }.URL())
                    .is_some_and(|url| self.ivars().scope.permits(&url));
            if !allowed && unsafe { response.isForMainFrame() } {
                self.ivars().error.replace(Some(BLOCKED));
            }
            done.call((if allowed {
                WKNavigationResponsePolicy::Allow
            } else {
                WKNavigationResponsePolicy::Cancel
            },));
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn committed(&self, view: &WKWebView, _nav: Option<&WKNavigation>) {
            self.ivars().error.replace(None);
            self.ivars()
                .committed
                .replace(absolute(unsafe { view.URL() }));
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed(&self, _view: &WKWebView, _nav: Option<&WKNavigation>, error: &NSError) {
            self.ivars().failed(error);
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn interrupted(&self, _view: &WKWebView, _nav: Option<&WKNavigation>, error: &NSError) {
            self.ivars().failed(error);
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn terminated(&self, _view: &WKWebView) {
            self.ivars().error.replace(Some(LOAD_FAILED));
        }
    }

    unsafe impl WKUIDelegate for Delegate {
        #[unsafe(method(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:))]
        fn media(
            &self,
            _view: &WKWebView,
            _origin: &WKSecurityOrigin,
            _frame: &WKFrameInfo,
            _kind: WKMediaCaptureType,
            done: &DynBlock<dyn Fn(WKPermissionDecision)>,
        ) {
            done.call((WKPermissionDecision::Deny,));
        }

        #[unsafe(method(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:))]
        fn files(
            &self,
            _view: &WKWebView,
            _parameters: &WKOpenPanelParameters,
            _frame: &WKFrameInfo,
            done: &DynBlock<dyn Fn(*mut NSArray<NSURL>)>,
        ) {
            done.call((std::ptr::null_mut(),));
        }
    }
);

#[derive(serde::Deserialize)]
pub struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    viewport: f64,
}

#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Navigate { url: String },
    Place { bounds: Option<Bounds> },
    Back,
    Forward,
    Reload,
    Status,
    Close,
}

#[derive(serde::Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    url: Option<String>,
    can_go_back: bool,
    can_go_forward: bool,
    loading: bool,
    error: Option<&'static str>,
}

struct Tab {
    view: Retained<WKWebView>,
    // The view holds weak references to both delegates.
    delegate: Retained<Delegate>,
}

impl Tab {
    fn new(parent: &NSView, scope: Scope) -> Self {
        let mtm = parent.mtm();
        let object = Delegate::alloc(mtm).set_ivars(Policy {
            scope,
            committed: RefCell::default(),
            error: RefCell::default(),
        });
        // SAFETY: all objects are constructed and used on AppKit's main thread.
        // The configuration is complete before the web view exists.
        unsafe {
            let delegate: Retained<Delegate> = msg_send![super(object), init];
            let config = WKWebViewConfiguration::new(mtm);
            config.setWebsiteDataStore(&WKWebsiteDataStore::nonPersistentDataStore(mtm));
            config
                .preferences()
                .setJavaScriptCanOpenWindowsAutomatically(false);
            config.preferences().setElementFullscreenEnabled(false);
            let view = WKWebView::initWithFrame_configuration(
                WKWebView::alloc(mtm),
                NSRect::ZERO,
                &config,
            );
            view.setHidden(true);
            view.setAllowsLinkPreview(false);
            view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            view.setUIDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            parent.addSubview(&view);
            Self { view, delegate }
        }
    }

    fn place(&self, parent: &NSView, bounds: Option<Bounds>) {
        let Some(b) = bounds else {
            return self.view.setHidden(true);
        };
        let size = parent.bounds().size;
        let scale = size.width / b.viewport;
        let (x, top, w, h) = (b.x * scale, b.y * scale, b.width * scale, b.height * scale);
        // Reject stale rectangles during window resize. Never cover the title or address bars.
        if !(x >= 0.
            && top >= 48.
            && w > 0.
            && h > 0.
            && x + w <= size.width + 1.
            && top + h <= size.height + 1.)
        {
            return self.view.setHidden(true);
        }
        let y = if parent.isFlipped() {
            top
        } else {
            size.height - top - h
        };
        self.view
            .setFrame(NSRect::new(NSPoint::new(x, y), NSSize::new(w, h)));
        self.view.setHidden(false);
    }

    fn status(&self) -> Status {
        let policy = self.delegate.ivars();
        // SAFETY: the tab retains the view for the duration of these main-thread reads.
        unsafe {
            let loading = self.view.isLoading();
            let mut url = policy.committed.borrow().clone();
            if !loading {
                // Include pushState and fragment changes only for the committed origin.
                if let (Some(old), Some(current)) = (&url, absolute(self.view.URL())) {
                    if let (Ok((from, _)), Ok((to, _))) = (address(old), address(&current)) {
                        if from.origin() == to.origin() {
                            url = Some(current);
                        }
                    }
                }
            }
            Status {
                url,
                loading,
                can_go_back: self.view.canGoBack(),
                can_go_forward: self.view.canGoForward(),
                error: *policy.error.borrow(),
            }
        }
    }
}

impl Drop for Tab {
    fn drop(&mut self) {
        // SAFETY: tabs live and are destroyed on the main thread.
        unsafe {
            self.view.stopLoading();
            self.view.setNavigationDelegate(None);
            self.view.setUIDelegate(None);
            self.view.removeFromSuperview();
        }
    }
}

thread_local! {
    static TABS: RefCell<HashMap<String, Tab>> = RefCell::default();
}

pub fn clear() {
    TABS.with_borrow_mut(HashMap::clear);
}

/// # Safety
/// The main window must own this content NSView for the duration of the call.
pub unsafe fn handle(
    parent: *mut std::ffi::c_void,
    id: String,
    action: Action,
) -> Result<Status, &'static str> {
    MainThreadMarker::new().ok_or("Browser requires the main thread.")?;
    let parent = parent.cast::<NSView>().as_ref().ok_or(LOAD_FAILED)?;
    TABS.with_borrow_mut(|tabs| {
        if matches!(action, Action::Close) {
            tabs.remove(&id);
            return Ok(Status::default());
        }
        if let Action::Navigate { url } = &action {
            let (url, scope) = address(url.trim())?;
            let target = NSURL::URLWithString(&NSString::from_str(url.as_str())).ok_or(INVALID)?;
            if !tabs.contains_key(&id) && tabs.len() >= 4 {
                return Err("Close a Browser tab first. Up to four can run at once.");
            }
            let tab = tabs.entry(id).or_insert_with(|| Tab::new(parent, scope));
            let policy = tab.delegate.ivars();
            if !policy.scope.permits(url.as_str()) {
                return Err(BLOCKED);
            }
            policy.error.replace(None);
            tab.view
                .loadRequest(&NSURLRequest::requestWithURL(&target))
                .ok_or(LOAD_FAILED)?;
            return Ok(tab.status());
        }
        let tab = tabs.get(&id).ok_or(LOAD_FAILED)?;
        match action {
            Action::Place { bounds } => tab.place(parent, bounds),
            Action::Back => {
                tab.view.goBack();
            }
            Action::Forward => {
                tab.view.goForward();
            }
            Action::Reload => {
                tab.view.reload();
            }
            Action::Status => (),
            Action::Navigate { .. } | Action::Close => unreachable!(),
        }
        Ok(tab.status())
    })
}
