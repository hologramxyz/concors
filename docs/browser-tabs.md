# Browser tabs on macOS

Choose **New tab options → Browser** in a project. Type an HTTPS address or paste a local
preview address such as `http://localhost:5173`, then press Enter. Localhost refers to the Mac
running Concors. Links in chat and the existing preview buttons still open externally. An HTML
attachment still opens as a static preview.

Each tab starts blank. A tab for a local preview stays on the same scheme, host and port.
Open another tab to change preview origins or switch between a preview and the web. Web tabs
can follow links to other HTTPS sites. The line below the address field shows the origin of
the last committed page, even while you edit the address.

Up to four live views can run at once. Switching tabs hides the view and keeps its page alive.
A hidden page may continue to run scripts and make requests. Close the tab to end that session.
Sessions are local and temporary. They do not follow you to another machine.

## Security boundary

- The shell creates each view with a separate, nonpersistent WebKit data store. Only the
  shell draws the address bar. The site receives no Tauri bridge, Concors protocol handlers,
  injected scripts, agent controls or automatically supplied preview credentials.
- The native delegate checks navigation requests and responses. It rejects credentials in
  addresses, custom schemes, downloads requested through navigation and new windows. It
  denies camera and microphone requests and cancels the file picker.
- The restrictions apply to document navigation. A site still has normal WebKit network
  access, including subresource requests. DNS resolution and requests made before a redirect
  is rejected are outside these checks. Use trusted sites and previews. A pasted URL can
  contain secrets that the destination will receive.
- The main app keeps its existing content security policy and capabilities. Other platforms
  keep using the system browser until their native isolation is verified.

## Packaged Mac checks before release

1. Open Browser from the empty project and from the tab strip. Confirm that the address
   field receives focus, no request starts before Go, and Back, Forward and Reload work.
2. With a controlled site, check that the page cannot access Tauri IPC or load app schemes.
   Try a blocked redirect, a popup, a download, a file input and a media permission request.
   Check the displayed origin after a failed navigation.
3. Set a test cookie and local storage value. A second tab on the same site and a reopened
   tab should both start clean. Switching to Terminal and back should preserve the first tab.
4. Resize the window, toggle the sidebar, open menus and dialogs, change projects and sign
   out. The native view should never cover shell controls or survive sign-out.
