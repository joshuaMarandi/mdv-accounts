import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicUrl } from "@/lib/public-origin";

// Open without signing in: the landing page, sign in, public document links (/p) and the API (/api/v1, key-protected).
const PUBLIC_PATHS = ["/", "/login", "/auth", "/forgot-password", "/reset-password", "/p", "/developers", "/api/v1", "/api/version", "/api/cron", "/icons", "/brand", "/q", "/r", "/rc", "/api/company-logo", "/api/project-logo", "/fonts"];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options));
        },
      },
    },
  );

  // Refreshes the session cookie when needed. Do not add logic between the client creation and this call.
  // Verifies the JWT locally with the cached signing keys and refreshes the cookie when needed.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || (p !== "/" && pathname.startsWith(p + "/")));

  if (!user && !isPublic) {
    return NextResponse.redirect(publicUrl(request, `/login?next=${encodeURIComponent(pathname)}`));
  }

  if (user && pathname === "/login") {
    return NextResponse.redirect(publicUrl(request, "/dashboard"));
  }

  return supabaseResponse;
}
