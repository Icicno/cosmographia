import 'dotenv/config';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  ContentType,
  ContentStatus,
  ContentVisibility,
  ContentLanguage,
} from '../src/generated/prisma/client';

/**
 * Idempotent Phase 0 seed script for Cosmographia.
 * Covers all 4 content types (`article`, `external`, `repo`, `tool`),
 * visibility modes (`public_full`, `public_summary`, `admin_only`),
 * bilingual external article, and draft state, while intentionally leaving
 * `uranus`, `neptune`, `ring_nebula`, and `helix_nebula` uncharted (0 records).
 */

interface SeedItem {
  slug: string;
  celestial_id: string;
  type: ContentType;
  subtype?: string | null;
  status: ContentStatus;
  visibility: ContentVisibility;
  language: ContentLanguage;
  title: string;
  summary: string;
  content_zh?: string | null;
  content_en?: string | null;
  source_url?: string | null;
  source_name?: string | null;
  favicon_url?: string | null;
  tags: string[];
  pinned?: boolean;
  sort_order?: number;
  fetched_at?: Date | null;
}

const SEED_ITEMS: readonly SeedItem[] = [
  {
    slug: 'about-cosmographia',
    celestial_id: 'sun',
    type: ContentType.article,
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.zh,
    title: '关于 Cosmographia · 宇宙纪实录',
    summary: '把知识库、精选外链、开源仓库与日常工具映射为一座可探索的三维星图。',
    content_zh: `# Cosmographia · 宇宙纪实录

欢迎来到 **Cosmographia**。这里以太阳系、银河系与深空全天球为空间骨架，将散落各处的文章笔记、外链译文、开源项目与高频工具锚定在具体天体之上。

## 空间索引规则

- **内太阳系**：高频知识库、生活随笔与近地轨道工具台
- **外太阳系与彗星带**：体系化专栏与精选外部长文
- **银河系与深空奇观**：开源仓库、Prompts / Skills 与宏观专题`,
    tags: ['cosmographia', 'about', 'manifesto'],
    pinned: true,
    sort_order: 10,
  },
  {
    slug: 'earth-orbital-log-01',
    celestial_id: 'earth',
    type: ContentType.article,
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.zh,
    title: '升空日志 #01：为什么用星图组织个人知识',
    summary: '空间记忆比扁平文件夹更持久——从地球平流层出发的第一次记录。',
    content_zh: `# 从平流层俯瞰

传统的博客按时间倒序线性堆叠，写完半年便沉入归档深处。将每类主题绑定到一颗熟悉的行星或星云后，检索不再只是翻页，而是一次有空间坐标的回访。`,
    tags: ['essay', 'pkm', 'spatial-ui'],
    pinned: false,
    sort_order: 20,
  },
  {
    slug: 'mars-r3f-logarithmic-depth',
    celestial_id: 'mars',
    type: ContentType.article,
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.zh,
    title: 'Three.js 对数深度缓冲与自定义 Shader 防穿透实践',
    summary: '在横跨数个数量级的太空场景中，如何用 logarithmicDepthBuffer 消除 Z-fighting。',
    content_zh: `# 对数深度缓冲实践

在太空尺度场景中，近裁剪面与远裁剪面相差数个数量级。开启 \`logarithmicDepthBuffer: true\` 后，手写 \`ShaderMaterial\` 必须显式包含 \`logdepthbuf_pars\` 与 \`logdepthbuf\` 片段，否则深度测试将与标准材质错位。`,
    tags: ['threejs', 'webgl', 'glsl', 'engineering'],
    pinned: true,
    sort_order: 15,
  },
  {
    slug: 'iss-tool-excalidraw',
    celestial_id: 'iss_station',
    type: ContentType.tool,
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.zh,
    title: 'Excalidraw',
    summary: '手绘风格架构白板与轻量流程图绘制工具。',
    source_url: 'https://excalidraw.com',
    source_name: 'excalidraw.com',
    favicon_url: 'https://excalidraw.com/favicon.ico',
    tags: ['whiteboard', 'diagram', 'design'],
    pinned: true,
    sort_order: 10,
  },
  {
    slug: 'iss-tool-transform-tools',
    celestial_id: 'iss_station',
    type: ContentType.tool,
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.zh,
    title: 'Transform Tools',
    summary: 'JSON、TypeScript、SVG 与多种数据格式的即时互转工作台。',
    source_url: 'https://transform.tools',
    source_name: 'transform.tools',
    favicon_url: 'https://transform.tools/static/favicon.png',
    tags: ['dev-tools', 'converter', 'typescript'],
    pinned: false,
    sort_order: 20,
  },
  {
    slug: 'halley-external-local-first-software',
    celestial_id: 'halley_comet',
    type: ContentType.external,
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.en,
    title: 'Local-First Software: You Own Your Data, in spite of the Cloud',
    summary: 'Ink & Switch 经典长文：探讨本地优先架构的七项核心原则与数据主权。',
    content_en: `# Local-First Software

Cloud apps made collaboration effortless, yet they also took away ownership and offline resilience. Local-first software keeps the primary copy of your data on your own device while syncing seamlessly across machines.`,
    content_zh: `# 本地优先软件

云端应用让协作变得唾手可得，却也悄悄拿走了数据所有权与离线韧性。本地优先软件将数据主副本留在用户自己的设备上，同时在多端之间无缝同步。`,
    source_url: 'https://www.inkandswitch.com/local-first/',
    source_name: 'Ink & Switch',
    tags: ['architecture', 'local-first', 'bilingual'],
    pinned: true,
    sort_order: 10,
    fetched_at: new Date('2026-11-01T00:00:00.000Z'),
  },
  {
    slug: 'hale-bopp-external-summary-only',
    celestial_id: 'hale_bopp',
    type: ContentType.external,
    status: ContentStatus.published,
    visibility: ContentVisibility.public_summary,
    language: ContentLanguage.zh,
    title: '长期主义与复杂系统的演化规律（仅摘要公开示例）',
    summary: '关于复杂系统如何在反馈循环中演化出稳定结构的读书摘录与个人批注。',
    content_zh: `# 仅管理员可见的完整摘录正文

该条记录配置为 \`public_summary\`：访客在未登录态下只能看到摘要与原文外链，接口不会返回本段全文。`,
    source_url: 'https://example.org/complex-systems-essay',
    source_name: 'Example Archive',
    tags: ['systems', 'humanities', 'summary-mode'],
    pinned: false,
    sort_order: 20,
    fetched_at: new Date('2026-11-10T00:00:00.000Z'),
  },
  {
    slug: 'sgr-a-cosmographia-repo',
    celestial_id: 'sagittarius_a',
    type: ContentType.repo,
    subtype: 'github',
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.zh,
    title: 'Cosmographia Core',
    summary: '基于 Next.js 16、React Three Fiber v9 与 Prisma 7 构建的 3D 宇宙个人网站引擎。',
    content_zh: `## 架构亮点

- 太阳系 / 银河系 / 深空天球三尺度无缝跃迁
- 移动端零 3D 依赖 SSR \`/archive\` 服务端分流
- 支持免构建后台与双模式 Markdown 编辑器`,
    source_url: 'https://github.com/cosmographia/cosmographia',
    source_name: 'GitHub',
    tags: ['nextjs', 'r3f', 'prisma', 'open-source'],
    pinned: true,
    sort_order: 10,
  },
  {
    slug: 'orion-prompt-architecture-reviewer',
    celestial_id: 'orion_nebula',
    type: ContentType.repo,
    subtype: 'prompt',
    status: ContentStatus.published,
    visibility: ContentVisibility.public_full,
    language: ContentLanguage.zh,
    title: '系统架构边界审查 Prompt',
    summary: '用于快速识别数据流单点故障、权限越界与不可逆迁移风险的审查指令模板。',
    content_zh: `\`\`\`markdown
你是一名资深系统架构审查官。请从以下四个维度审阅给定设计方案：
1. 数据一致性与软删除边界
2. 鉴权、CSRF 与 SSRF 安全隔离
3. 降级与无外部依赖容错路径
4. 长期演进与回滚成本
\`\`\``,
    tags: ['prompt', 'architecture', 'review'],
    pinned: false,
    sort_order: 10,
  },
  {
    slug: 'jupiter-draft-beacon-sample',
    celestial_id: 'jupiter',
    type: ContentType.article,
    status: ContentStatus.draft,
    visibility: ContentVisibility.admin_only,
    language: ContentLanguage.zh,
    title: 'AI Agent 多阶段工作流笔记（草稿 / 仅管理员可见）',
    summary: '验证管理员琥珀色虚线信标与匿名接口零草稿泄露的样本记录。',
    content_zh: `# 内部草稿

本条记录处于 \`draft\` + \`admin_only\` 状态，仅在管理员鉴权后通过 \`/api/admin/index\` 可见。`,
    tags: ['ai', 'agent', 'draft'],
    pinned: false,
    sort_order: 30,
  },
];

function normalizePgConnectionString(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const sslmode = parsed.searchParams.get('sslmode');
    const hasCompat = parsed.searchParams.has('uselibpqcompat');
    const hasRootCert = parsed.searchParams.has('sslrootcert');

    // Align node-pg v8 `sslmode=require` with standard libpq/Prisma semantics
    // so Supabase's TLS certificate chain succeeds without warning or P1011 errors.
    if (sslmode === 'require' && !hasCompat && !hasRootCert) {
      parsed.searchParams.set('uselibpqcompat', 'true');
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

async function main() {
  const rawConnectionString =
    process.env.DIRECT_URL?.trim() || process.env.DATABASE_URL?.trim();

  if (!rawConnectionString) {
    throw new Error('Missing DIRECT_URL or DATABASE_URL for seeding.');
  }

  const connectionString = normalizePgConnectionString(rawConnectionString);
  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    for (const item of SEED_ITEMS) {
      await prisma.cosmicContent.upsert({
        where: { slug: item.slug },
        create: {
          slug: item.slug,
          celestial_id: item.celestial_id,
          type: item.type,
          subtype: item.subtype ?? null,
          status: item.status,
          visibility: item.visibility,
          language: item.language,
          title: item.title,
          summary: item.summary,
          content_zh: item.content_zh ?? null,
          content_en: item.content_en ?? null,
          source_url: item.source_url ?? null,
          source_name: item.source_name ?? null,
          favicon_url: item.favicon_url ?? null,
          tags: item.tags,
          pinned: item.pinned ?? false,
          sort_order: item.sort_order ?? 0,
          fetched_at: item.fetched_at ?? null,
        },
        update: {
          celestial_id: item.celestial_id,
          type: item.type,
          subtype: item.subtype ?? null,
          status: item.status,
          visibility: item.visibility,
          language: item.language,
          title: item.title,
          summary: item.summary,
          content_zh: item.content_zh ?? null,
          content_en: item.content_en ?? null,
          source_url: item.source_url ?? null,
          source_name: item.source_name ?? null,
          favicon_url: item.favicon_url ?? null,
          tags: item.tags,
          pinned: item.pinned ?? false,
          sort_order: item.sort_order ?? 0,
          fetched_at: item.fetched_at ?? null,
          deleted_at: null,
        },
      });
    }

    const total = await prisma.cosmicContent.count();
    console.log(
      `[cosmographia:seed] Upserted ${SEED_ITEMS.length} seed records (total in cosmic_contents: ${total}).`
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[cosmographia:seed] Failed:', err);
  process.exit(1);
});
