REVOKE INSERT, UPDATE, DELETE ON TABLE public.assets FROM anon;
DROP POLICY IF EXISTS assets_public_insert ON public.assets;
DROP POLICY IF EXISTS assets_public_update ON public.assets;
DROP POLICY IF EXISTS assets_public_delete ON public.assets;