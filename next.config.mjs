// Marca de cada build: a aba aberta compara a dela com a do servidor (/admin/status)
// para perceber que saiu versão nova, cujas Server Actions ela não consegue mais chamar.
// O Next compila cliente e servidor em processos separados que releem este arquivo:
// gravada no process.env, a marca é herdada por eles em vez de calculada de novo
// (com Date.now() direto, cada lado tinha a sua e toda falha virava "painel atualizado").
process.env.PANEL_BUILD_ID ||= Date.now().toString(36);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_ID: process.env.PANEL_BUILD_ID },
  images: {
    // A Cloudflare não otimiza imagem de graça: as fotos saem direto do Supabase Storage.
    unoptimized: true,
    // Fotos enviadas pelo painel (bucket público 'site-images' do Supabase Storage).
    remotePatterns: [{ protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/public/**" }],
  },
  experimental: {
    // Upload de foto do painel passa por Server Action (padrão do Next é 1 MB).
    serverActions: { bodySizeLimit: "4.5mb" },
    // Volta a uma seção recém-aberta sem ir ao servidor. As actions chamam
    // revalidatePath, que limpa esse cache, então nada fica desatualizado após salvar.
    staleTimes: { dynamic: 30 },
  },
};

export default nextConfig;
