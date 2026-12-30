import { clearAcceptanceRunState } from "./acceptance-state";

export default async function acceptanceSetup() {
  await clearAcceptanceRunState();
}
