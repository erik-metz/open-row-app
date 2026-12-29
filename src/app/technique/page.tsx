import AppShell from "@/components/account/AppShell";
import TechniqueLibrary from "@/components/technique/TechniqueLibrary";

export const metadata = { title: "Technique · OpenRowApp" };

export default function Page() {
  return <AppShell><TechniqueLibrary /></AppShell>;
}
