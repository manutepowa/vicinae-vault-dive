import { defaultServices } from "./services";
import { VaultView } from "./views/vault-view";

export default function Command() {
  return <VaultView services={defaultServices} />;
}
