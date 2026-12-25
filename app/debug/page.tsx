import type { Metadata } from "next";
import DebugPanel from "@/components/DebugPanel";

export const metadata: Metadata = {
  title: "Sunline AR — check the numbers",
  description: "Verification page: Sun and Moon position, corrections and raw SunCalc values for one place and time.",
};

export default function DebugPage() {
  return <DebugPanel />;
}
