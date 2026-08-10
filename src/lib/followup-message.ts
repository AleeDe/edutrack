/**
 * Follow-up reminder wording.
 *
 * Two rules shape everything here:
 *
 * 1. Keep it short. The invoice image carries the full breakdown, so the
 *    message only needs the balance and a way to reply. A long message reads
 *    as pressure regardless of the words in it.
 *
 * 2. Assume good faith. A parent behind on fees is usually not ignoring the
 *    bill — money is tight, or the message was missed. So the wording never
 *    accuses, never mentions consequences for the child, and always offers a
 *    way out (talk to us, pay in instalments). Even the last reminder goes no
 *    further than "please talk to us".
 */

import { formatCurrency } from "@/lib/format";
import { INSTITUTE } from "@/lib/institute";

export interface FollowupInput {
  fatherName: string;
  familyName: string;
  studentNames: string[];
  invoiceNo: string;
  month: string;
  year: number;
  netPayable: number;
  paid: number;
  outstanding: number;
  /** How many reminders have already gone out for this invoice. */
  previousCount: number;
}

/**
 * The body, chosen by history. Each one leads with the parent rather than the
 * money, and frames the message as ours to apologise for, not theirs to
 * explain.
 */
function body(count: number, hasPartPaid: boolean, outstanding: number): string[] {
  if (hasPartPaid) {
    return [
      "Aap ki ada ki gayi raqam mausool ho gayi hai — bohot shukriya! 🌟",
      "",
      `Sirf *${formatCurrency(outstanding)}* baqi hai, jab aap ke liye munasib ho.`,
    ];
  }

  if (count === 0) {
    return [
      "Umeed hai aap khairiyat se hongay. 😊",
      "",
      `Ye sirf ek halka sa yaad-dehani hai — *${formatCurrency(
        outstanding
      )}* baqaya hai.`,
    ];
  }

  if (count === 1) {
    return [
      "Umeed hai aap theek hongay. 😊",
      "",
      "Shayad hamara pichhla paigham nazar se reh gaya ho —",
      `is liye dobara bhej rahe hain. Baqaya: *${formatCurrency(outstanding)}*`,
    ];
  }

  // Third and beyond: shift entirely from the bill to the relationship.
  return [
    "Umeed hai sab khairiyat hai. 🤝",
    "",
    "Hum sirf ye jaanna chahte hain ke aap theek hain —",
    `agar koi mushkil hai to hamein zaroor batayein. Baqaya: *${formatCurrency(
      outstanding
    )}*`,
  ];
}

/** Closing line — always an offer of help, never a warning. */
function closer(count: number): string {
  if (count >= 2) {
    return "Agar abhi adaigi mushkil hai to hum se baat karein — qiston mein bhi ho sakti hai. Hum aap ke saath hain. 🤲";
  }
  if (count === 1) {
    return "Agar aap ada kar chuke hain to hamein bata dein, aur kisi mushkil mein bila jhijhak raabta karein. 🤲";
  }
  return "Agar aap pehle hi ada kar chuke hain to is paigham ko nazar-andaz karein. 🙏";
}

/** Builds the follow-up message — short, warm, and easy to reply to. */
export function buildFollowupMessage(input: FollowupInput): string {
  const hasPartPaid = input.paid > 0 && input.outstanding > 0;

  return [
    ...body(input.previousCount, hasPartPaid, input.outstanding),
    "",
    `🧾 ${input.invoiceNo} · ${input.month} ${input.year}`,
    "",
    closer(input.previousCount),
    "",
    `_${INSTITUTE.name}_`,
  ].join("\n");
}
