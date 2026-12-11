// Kenyan phone numbers. Customers type them every way: 0712 345 678,
// 712345678, +254712345678, 254 712 345 678. Stored as "+254 712 345 678".

export function normalisePhone(input: string): string | null {
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("254")) digits = digits.slice(3);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  // Mobile numbers start with 7 or 1 (Safaricom, Airtel, Telkom); landlines
  // such as Mombasa's 041 have 9 digits after the 0 as well.
  if (digits.length !== 9 || !/^[1-9]/.test(digits)) return null;
  return `+254 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

/** "+254 712 345 678" -> "+254712345678" for tel: links. */
export function telHref(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

/** A WhatsApp chat with this number, optionally with a message ready to send. */
export function whatsappHref(phone: string, text?: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0/, "254");
  const base = `https://wa.me/${digits}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}
