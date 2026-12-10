/** Test-only entry: the Home SDK `<Shot>` in a page built exactly like the tutorial (single file). */
import { createRoot } from "react-dom/client";
import {
  createHomeClient,
  createWindowTransport,
  installStorageShim,
  Shot,
  setHomeClient,
  useDashboardTheme,
} from "../../../../src/sdk/index";

function Page() {
  useDashboardTheme();
  return (
    <>
      <Shot id="anatomy" alt="Anatomy" />
      <Shot id="absent" alt="Absent" />
    </>
  );
}

installStorageShim();
const client = createHomeClient({ transport: createWindowTransport(), initialLang: "en" });
setHomeClient(client);
createRoot(document.getElementById("root") as HTMLElement).render(<Page />);
client.start();
