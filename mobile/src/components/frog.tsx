import type { FC } from "react";
import type { SvgProps } from "react-native-svg";

import FrogBorrower from "@/assets/mascot/frog-borrower.svg";
import FrogCelebrate from "@/assets/mascot/frog-celebrate.svg";
import FrogEmpty from "@/assets/mascot/frog-empty.svg";
import FrogError from "@/assets/mascot/frog-error.svg";
import FrogHappy from "@/assets/mascot/frog-happy.svg";
import FrogNewLoan from "@/assets/mascot/frog-new-loan.svg";
import FrogOffline from "@/assets/mascot/frog-offline.svg";
import FrogOverdue from "@/assets/mascot/frog-overdue.svg";
import FrogPayment from "@/assets/mascot/frog-payment.svg";
import FrogReminder from "@/assets/mascot/frog-reminder.svg";
import FrogSearchEmpty from "@/assets/mascot/frog-search-empty.svg";
import FrogSecurity from "@/assets/mascot/frog-security.svg";
import FrogSyncing from "@/assets/mascot/frog-syncing.svg";
import FrogThinking from "@/assets/mascot/frog-thinking.svg";
import FrogWarning from "@/assets/mascot/frog-warning.svg";
import FrogWelcome from "@/assets/mascot/frog-welcome.svg";

const MOODS = {
  borrower: FrogBorrower,
  celebrate: FrogCelebrate,
  empty: FrogEmpty,
  error: FrogError,
  happy: FrogHappy,
  newLoan: FrogNewLoan,
  offline: FrogOffline,
  overdue: FrogOverdue,
  payment: FrogPayment,
  reminder: FrogReminder,
  searchEmpty: FrogSearchEmpty,
  security: FrogSecurity,
  syncing: FrogSyncing,
  thinking: FrogThinking,
  warning: FrogWarning,
  welcome: FrogWelcome,
} satisfies Record<string, FC<SvgProps>>;

export type FrogMood = keyof typeof MOODS;

interface FrogProps {
  mood: FrogMood;
  size?: number;
}

/** Bai the Frog. Decorative: screen readers skip it. */
export function Frog({ mood, size = 96 }: FrogProps) {
  const Art = MOODS[mood];
  return (
    <Art
      width={size}
      height={size}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    />
  );
}
