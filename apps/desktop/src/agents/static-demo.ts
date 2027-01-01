/**
 * A page an agent attached runs from its saved file, with no server: its scripts work, but only
 * inside a sandboxed frame with an opaque origin and a policy that allows no request at all, so
 * it can reach neither Concors nor the network.
 */
export const DEMO_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'; webrtc 'block'";

/** Permit local interactions in the browser without granting same-origin or popup access. */
export const DEMO_SANDBOX = "allow-scripts allow-forms";

/** What a page tells whatever holds it when the policy stopped it loading from the internet. */
export const PAGE_BLOCKED = "concors-page-blocked";

/** Shown with a page that tried: without it, a missing chart or picture has no explanation. */
/** What a framed page tells what holds it when Escape was pressed in it and the page left it alone. */
export const PAGE_ESCAPE = "concors-page-escape";

export const PAGE_BLOCKED_NOTICE =
  "This page tried to load files from the internet, which attached pages cannot do. Parts of it may be missing.";

/**
 * Goes ahead of the page, before any of its scripts.
 * - The policy allows no request, and a link out of the page would only replace it with a
 *   blocked frame, so links elsewhere do nothing; links within the page work.
 * - When the policy stops a request to the internet, the page says so once to what holds it (a
 *   frame's parent, or the phone's web view), which shows PAGE_BLOCKED_NOTICE. That one fixed word
 *   is all that crosses; nothing comes back in.
 * - Keys pressed in a frame never reach what holds it, so Escape the page did not use is passed up
 *   as one more fixed word: the panel a page is open in closes on it. It is sent once the page's
 *   own listeners, which are added after this one, have had the key.
 * - Peer connections are not requests the policy's fetch rules see, so they are taken away too.
 */
const GUARD = `(function(){
addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href],area[href]");if(a&&a.getAttribute("href").charAt(0)!=="#")e.preventDefault()},true);
var told=false;
document.addEventListener("securitypolicyviolation",function(e){if(told||!/^(https?|wss?):/i.test(e.blockedURI||""))return;told=true;try{if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage("${PAGE_BLOCKED}");else parent.postMessage("${PAGE_BLOCKED}","*")}catch(_){}});
addEventListener("keydown",function(e){if(e.key!=="Escape"||parent===self||window.ReactNativeWebView)return;setTimeout(function(){if(e.defaultPrevented)return;try{parent.postMessage("${PAGE_ESCAPE}","*")}catch(_){}})});
["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel"].forEach(function(n){try{Object.defineProperty(window,n,{value:undefined,configurable:false,writable:false})}catch(_){}});
})()`;

const HEAD =
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${DEMO_POLICY}">` +
  `<script>${GUARD}</script>`;

/**
 * For a wrapper that frames the page: passes the page's words up to what holds the wrapper, or,
 * when the wrapper is the whole browser tab, shows the notice itself.
 */
const RELAY = `<p id="n" hidden style="margin:0;padding:8px 12px;font:13px system-ui,sans-serif;color:#555;border-bottom:1px solid #ddd">${PAGE_BLOCKED_NOTICE}</p><script>addEventListener("message",function(e){if((e.data!=="${PAGE_BLOCKED}"&&e.data!=="${PAGE_ESCAPE}")||e.source!==frames[0])return;if(parent!==self)parent.postMessage(e.data,"*");else if(e.data==="${PAGE_BLOCKED}")document.getElementById("n").hidden=false})</script>`;

/** The page with the policy inside it, as a `data:` address for a frame where no header can carry it. */
export function demoDataUrl(data: string): string {
  const file = btoa(HEAD + atob(data));
  return `data:text/html;base64,${file}`;
}

/** The page as text with the policy ahead of it, for a frame or web view that takes a document. */
export function demoDocument(data: string): string {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return HEAD + new TextDecoder().decode(bytes);
}

/** Run the demo in an opaque-origin frame, never in the Concors web app or the wrapper page. */
export function staticDemo(data: string): string {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${DEMO_POLICY}; frame-src data:"><title>Concors demo</title><style>html,body{height:100%;margin:0}@media (prefers-color-scheme:dark){#n{background:#1a1a1a;color:#a0a0a0!important;border-color:#3c3c3c!important}}body{display:flex;flex-direction:column}iframe{flex:1;width:100%;border:0;display:block}</style>${RELAY}<iframe title="Interactive demo" sandbox="${DEMO_SANDBOX}" referrerpolicy="no-referrer" src="${demoDataUrl(data)}"></iframe>`;
}
