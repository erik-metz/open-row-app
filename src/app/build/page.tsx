import AppShell from "@/components/account/AppShell";
import BuildPage from "@/components/build/BuildPage";

export const metadata = { title: "Build the sensor · OpenRowApp" };

export default function Page() {
  return <AppShell><BuildPage /></AppShell>;
}
