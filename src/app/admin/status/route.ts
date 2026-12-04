import { NextResponse } from "next/server";
import { getPanelUser } from "@/lib/auth/require-admin";

export const dynamic = "force-dynamic";

/**
 * Versão no ar e, com ?sessao=1, se a sessão ainda vale. O painel chama isto para
 * explicar uma falha (src/lib/panel/problems.ts). Fica fora da checagem do middleware
 * para responder JSON mesmo com a sessão vencida, em vez de redirecionar ao login.
 */
export async function GET(request: Request) {
  const checkSession = new URL(request.url).searchParams.has("sessao");
  const body: { build: string; signedIn?: boolean } = { build: process.env.NEXT_PUBLIC_BUILD_ID ?? "" };
  if (checkSession) body.signedIn = (await getPanelUser().catch(() => null)) != null;
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
