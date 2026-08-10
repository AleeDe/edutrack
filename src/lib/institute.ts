/**
 * Institute details printed on every invoice.
 *
 * Edit these values — they appear in the invoice header and footer. Anything
 * left blank is simply omitted from the printed invoice rather than showing an
 * empty line.
 */
export const INSTITUTE = {
  name: "EduTrack Coaching Center",
  tagline: "Excellence in Education",
  address: "",
  phone: "",
  email: "",
  /**
   * Name printed under the signature line, and the name the handwritten
   * signature mark is drawn for. The drawn strokes spell "Ali" — if you change
   * this to a different name, update DigitalSignature's path data to match.
   */
  signatoryName: "Ali",
  /** Shown in small print at the bottom of each invoice. */
  footerNote: "This is a computer-generated invoice.",
} as const;
