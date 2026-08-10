import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { isAdminEmail } from "@/lib/auth";
import {
  SCAN_COOKIE,
  SCAN_TOKEN_PARAM,
  scanCookieOptions,
  tokenMatches,
} from "@/lib/scan-auth";

/**
 * Every route except /login requires the administrator session.
 *
 * Also refreshes the auth cookie on each request — Server Components can't
 * write cookies, so without this the session would expire mid-session.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  /**
   * The login-free scanner, checked before Supabase is even consulted.
   *
   * It is the one route that a bearer token can open. Access is granted by
   * the token in the query string (first visit) or the cookie it is exchanged
   * for (every visit after). Anything without either falls through to the
   * normal admin gate below, so an unauthorised visitor to /scan just gets
   * the login page.
   */
  if (pathname === "/scan" || pathname.startsWith("/scan/")) {
    const supplied = request.nextUrl.searchParams.get(SCAN_TOKEN_PARAM);
    const cookieToken = request.cookies.get(SCAN_COOKIE)?.value;

    if (tokenMatches(supplied)) {
      // Strip the token from the URL and store it as an httpOnly cookie, so
      // it stops living in the address bar, history and shared screenshots.
      const clean = request.nextUrl.clone();
      clean.searchParams.delete(SCAN_TOKEN_PARAM);
      const redirect = NextResponse.redirect(clean);
      redirect.cookies.set(
        SCAN_COOKIE,
        supplied!,
        scanCookieOptions(request.nextUrl.protocol === "https:")
      );
      return redirect;
    }

    if (tokenMatches(cookieToken)) {
      return NextResponse.next({ request });
    }
    // No valid token — fall through to the admin session check, so a signed-in
    // admin can still open /scan directly from the app.
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // getUser() revalidates against Auth; getSession() would trust the cookie.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isLoginRoute = pathname === "/login";

  if (user && !isAdminEmail(user.email)) {
    // Authenticated, but not the admin — end the session and bounce out.
    await supabase.auth.signOut();
    if (isLoginRoute) return response;

    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?error=not-admin";
    return NextResponse.redirect(url);
  }

  if (!user && !isLoginRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Return the visitor where they were headed once they sign in.
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  if (user && isLoginRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  // Everything except Next internals and static assets.
  //
  // The whole of `_next` is excluded, not just `_next/static` and
  // `_next/image`: `next dev` serves HMR chunks and other runtime files from
  // sibling paths, and redirecting those to /login hands the browser HTML
  // where it expects JavaScript.
  matcher: [
    "/((?!_next/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
