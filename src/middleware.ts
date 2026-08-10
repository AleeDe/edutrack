import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { isAdminEmail } from "@/lib/auth";

/**
 * Every route except /login requires the administrator session.
 *
 * Also refreshes the auth cookie on each request — Server Components can't
 * write cookies, so without this the session would expire mid-session. That
 * refresh is what keeps the saved /scan shortcut working day after day
 * without a new sign-in.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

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
  // manifest.webmanifest is excluded because the browser fetches it without
  // credentials when installing to the home screen; redirecting it to /login
  // returns HTML where a manifest is expected and the install silently fails.
  // It names the app and its start URL — nothing that isn't already public.
  matcher: [
    "/((?!_next/|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
