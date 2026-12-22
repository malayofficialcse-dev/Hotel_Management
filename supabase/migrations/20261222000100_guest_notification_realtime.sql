-- Link StayEase's existing user IDs to their Supabase Auth identities. This
-- handles accounts that existed in StayEase before Supabase Auth was linked.
CREATE TABLE IF NOT EXISTS public.stayease_realtime_identities (
  app_user_id uuid PRIMARY KEY,
  supabase_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE
);

ALTER TABLE public.stayease_realtime_identities ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.stayease_realtime_identities TO authenticated;
GRANT ALL ON public.stayease_realtime_identities TO service_role;

DROP POLICY IF EXISTS "Users can read their own StayEase Realtime identity"
  ON public.stayease_realtime_identities;
CREATE POLICY "Users can read their own StayEase Realtime identity"
  ON public.stayease_realtime_identities
  FOR SELECT TO authenticated
  USING (supabase_user_id = (SELECT auth.uid()));

-- A guest can read broadcasts only on the topic for their mapped StayEase ID.
DROP POLICY IF EXISTS "Guests can receive their notification broadcasts"
  ON realtime.messages;
CREATE POLICY "Guests can receive their notification broadcasts"
  ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    extension = 'broadcast'
    AND EXISTS (
      SELECT 1
      FROM public.stayease_realtime_identities AS identity_map
      WHERE identity_map.app_user_id = split_part((SELECT realtime.topic()), ':', 2)::uuid
        AND identity_map.supabase_user_id = (SELECT auth.uid())
    )
  );
