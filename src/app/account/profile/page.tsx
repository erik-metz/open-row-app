import AppShell from "@/components/account/AppShell";
import ProfileForm from "@/components/account/ProfileForm";

export const metadata = { title: "Profile · OpenRowApp" };

export default function Page() {
  return <AppShell><ProfileForm /></AppShell>;
}
