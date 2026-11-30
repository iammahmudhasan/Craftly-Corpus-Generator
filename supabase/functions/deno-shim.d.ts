// Editor/TypeScript shim for Supabase Edge Functions (Deno runtime)
// Allows IDE type-checking against local @supabase/supabase-js types without altering Deno imports.

declare module 'https://esm.sh/@supabase/supabase-js@2' {
  export * from '@supabase/supabase-js';
}

declare namespace Deno {
  export const env: {
    get(key: string): string | undefined;
  };

  export function serve(
    handler: (req: Request) => Response | Promise<Response>
  ): void;
}
