import { Directory } from "expo-file-system";
import { useState } from "react";
import { Modal } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { Button, Notice, useTheme } from "../ui";
import { PAGE_BLOCKED, PAGE_BLOCKED_NOTICE } from "./page-blocked";

export async function saveAttachment(name: string, data: string) {
  const folder = await Directory.pickDirectoryAsync();
  if (folder.list().some((entry) => entry.name === name))
    throw new Error("A file with that name already exists. Choose another folder.");
  const file = folder.createFile(name, null);
  file.write(data, { encoding: "base64" });
}

/** An attached page in a separate view, apart from the workspace and its message bridge. */
export function AttachmentDemo({ html, close }: { html: string; close: () => void }) {
  const [blocked, setBlocked] = useState(false);
  const theme = useTheme();
  return (
    <Modal onRequestClose={close} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
        <Button onPress={close}>Close preview</Button>
        {blocked && <Notice>{PAGE_BLOCKED_NOTICE}</Notice>}
        <WebView
          // The page can say one fixed word: that it was stopped loading from the internet.
          onMessage={({ nativeEvent }) => {
            if (nativeEvent.data === PAGE_BLOCKED) setBlocked(true);
          }}
          style={{ backgroundColor: "white" }}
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
          // The page carries a policy that allows no request (agents/static-demo.ts), and nothing
          // reaches it from the app: scripts can only change the page itself.
          javaScriptEnabled
          javaScriptCanOpenWindowsAutomatically={false}
          setSupportMultipleWindows={false}
        />
      </SafeAreaView>
    </Modal>
  );
}
