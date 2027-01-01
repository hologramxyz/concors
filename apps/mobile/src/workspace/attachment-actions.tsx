import { Directory } from "expo-file-system";
import { Modal } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { Button } from "../ui";

export async function saveAttachment(name: string, data: string) {
  const folder = await Directory.pickDirectoryAsync();
  if (folder.list().some((entry) => entry.name === name))
    throw new Error("A file with that name already exists. Choose another folder.");
  const file = folder.createFile(name, null);
  file.write(data, { encoding: "base64" });
}

/** A read-only HTML artifact in a separate view with no workspace message bridge. */
export function AttachmentDemo({ html, close }: { html: string; close: () => void }) {
  return (
    <Modal onRequestClose={close} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1 }}>
        <Button onPress={close}>Close preview</Button>
        <WebView
          source={{ html }}
          incognito
          originWhitelist={["*"]}
          onShouldStartLoadWithRequest={({ url }) =>
            url === "about:blank" || url.startsWith("data:text/html;base64,")
          }
          allowFileAccess={false}
          domStorageEnabled={false}
          mixedContentMode="never"
          dataDetectorTypes="none"
          // The page carries a policy that allows no request (agents/static-demo.ts), and this view
          // has no bridge to the app: scripts can only change the page itself.
          javaScriptEnabled
          javaScriptCanOpenWindowsAutomatically={false}
          setSupportMultipleWindows={false}
        />
      </SafeAreaView>
    </Modal>
  );
}
