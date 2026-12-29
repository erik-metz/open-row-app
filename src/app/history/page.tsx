import AppShell from "@/components/account/AppShell";
import HistoryPage from "@/components/history/HistoryPage";

export const metadata = { title: "History · OpenRowApp" };

export default function Page() {
  return <AppShell><HistoryPage /></AppShell>;
}
