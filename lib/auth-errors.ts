export function authErrorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  if (/email.*rate.?limit|over_email_send_rate_limit/i.test(message)) {
    return "Supabase’s built-in email service has reached its project limit (2 emails per hour). Wait for the limit to reset, or configure custom SMTP in Supabase Dashboard → Authentication → SMTP Settings, then adjust Authentication → Rate Limits.";
  }
  if (/email_address_not_authorized/i.test(message)) {
    return "Supabase’s built-in email service only sends to project organization members. Add this address to the Supabase organization, or configure custom SMTP.";
  }
  return message;
}
