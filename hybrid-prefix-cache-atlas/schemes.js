const SCHEMES = [
  {
    id: 'vllm_v1',
    group: 'engine',
    short: 'vLLM v1 统一块池',
    dot: '#2563eb',
    badge: '单物理块池 · 全局 LRU',
    badgeClass: 'full',
    title: 'vLLM v1（Unified BlockPool + Global LRU + 释放时机不对称）',
    phys: '不是静态分池！通过 kv_cache_planning 将所有 attention/state group 打包成相同字节大小的物理页（aliasing），共享同一个 BlockPool。',
    logic: '所有 group 共享同一条全局 FreeKVCacheBlockQueue（LRU）。但不同 Manager 释放块的时机截然不同：SWA/Mamba 在请求运行期间调用 remove_skipped_blocks() / deprioritize_blocks() 提前释放旧窗或过期状态块。',
    scope: 'vLLM v1 所有 Hybrid 模型（Full + SWA / Mamba / 压缩层）。',
    code: ['v1/core/block_pool.py (FreeKVCacheBlockQueue)', 'v1/core/kv_cache_planning.py (_get_packed_kv_cache_groups)', 'v1/core/single_type_kv_cache_manager.py (remove_skipped_blocks)'],
    flaws: [
      '隐式前缀错位依然存在：根因不是“独立 LRU”，而是 SWA/Mamba 块被提前放回全局队头（deprioritize_blocks）优先回收，而同一前缀对应的 Full 块仍滞留在队尾！',
      '无耦合回收机制：当旧请求滑窗外/被取代的 Mamba 块先被全局队列覆写后，挂在同一前缀上的 Full 块无法被无损命中，沦为隐式失效滞留块。',
      '全局队列只看块级 LRU 顺序与释放位置，不感知前缀树拓扑扇出，也未建模跨组重算代价差异。'
    ],
    drawSvg: () => `
      <svg viewBox="0 0 680 330" xmlns="http://www.w3.org/2000/svg">
        <text x="16" y="22" font-size="12" font-weight="700" fill="var(--text-muted)">vLLM v1 逻辑层：同页字节对齐 → 单一全局 LRU 队列，但入队时机不对称</text>
        <!-- Managers -->
        <rect x="16" y="34" width="290" height="72" rx="9" fill="var(--full-soft)" stroke="var(--full-border)" stroke-width="1.5"/>
        <text x="30" y="56" font-size="13" font-weight="700" fill="var(--full)">FullAttentionManager</text>
        <text x="30" y="75" font-size="12" fill="var(--text-secondary)">请求结束后才释放块 → 排在 LRU 队尾（最晚淘汰）</text>
        <text x="30" y="93" font-size="11.5" fill="var(--text-muted)" class="mono">append_n(blocks_to_evict_last)</text>

        <rect x="374" y="34" width="290" height="72" rx="9" fill="var(--linear-soft)" stroke="var(--linear-border)" stroke-width="1.5"/>
        <text x="388" y="56" font-size="13" font-weight="700" fill="var(--linear)">SlidingWindow / MambaManager</text>
        <text x="388" y="75" font-size="12" fill="var(--text-secondary)">运行中提前释放窗外/历史块 → 塞到队头（最早淘汰）</text>
        <text x="388" y="93" font-size="11.5" fill="var(--tomb)" font-weight="600" class="mono">remove_skipped_blocks() + deprioritize()</text>

        <!-- Arrows into Global Queue -->
        <path d="M 160 106 L 160 128 L 540 128 L 540 144" fill="none" stroke="var(--full)" stroke-width="2"/>
        <polygon points="540,149 535,140 545,140" fill="var(--full)"/>
        <path d="M 520 106 L 520 118 L 130 118 L 130 144" fill="none" stroke="var(--tomb)" stroke-width="2"/>
        <polygon points="130,149 125,140 135,140" fill="var(--tomb)"/>

        <!-- Global LRU Queue -->
        <text x="16" y="143" font-size="12" font-weight="700" fill="var(--text-muted)">单一物理 BlockPool · 全局 FreeKVCacheBlockQueue（从左端 popleft 优先淘汰）</text>
        <rect x="16" y="152" width="648" height="78" rx="10" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.5"/>

        <rect x="26" y="164" width="128" height="54" rx="7" fill="var(--tomb-soft)" stroke="var(--tomb)" stroke-width="1.5" stroke-dasharray="4 2"/>
        <text x="90" y="186" text-anchor="middle" font-size="12" font-weight="700" fill="var(--tomb)">队头：最先淘汰</text>
        <text x="90" y="204" text-anchor="middle" font-size="11" fill="var(--text-secondary)">提前释放的 SWA/Mamba</text>

        <rect x="164" y="164" width="110" height="54" rx="7" fill="var(--swa-soft)" stroke="var(--swa-border)"/>
        <text x="219" y="188" text-anchor="middle" font-size="12" font-weight="700" fill="var(--swa)">较老 Aux 块</text>
        <text x="219" y="205" text-anchor="middle" font-size="11" fill="var(--text-muted)">Group #1</text>

        <rect x="284" y="164" width="120" height="54" rx="7" fill="var(--full-soft)" stroke="var(--full-border)"/>
        <text x="344" y="188" text-anchor="middle" font-size="12" font-weight="700" fill="var(--full)">混合历史 Full 块</text>
        <text x="344" y="205" text-anchor="middle" font-size="11" fill="var(--text-muted)">Group #0</text>

        <rect x="414" y="164" width="238" height="54" rx="7" fill="var(--full)"/>
        <text x="533" y="186" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">队尾：最晚淘汰（刚结束请求的 Full 块）</text>
        <text x="533" y="204" text-anchor="middle" font-size="11" fill="#dbeafe">其配对的 Aux 块可能已在左端被覆写！</text>

        <!-- Consequence box -->
        <rect x="16" y="246" width="648" height="74" rx="10" fill="var(--zombie-soft)" stroke="var(--zombie-border)"/>
        <text x="32" y="269" font-size="13" font-weight="700" fill="var(--zombie)">关键洞察：统一物理池 ≠ 消除跨组前缀错位</text>
        <text x="32" y="290" font-size="12" fill="var(--text)">1. 同一页字节对齐解决了静态显存孤岛，但释放时机不对称导致“Aux 块早死、Full 块晚死”。</text>
        <text x="32" y="308" font-size="12" fill="var(--text)">2. 匹配时 find_longest_cache_hit 取各组交集 → 缺失 Aux 锚点使滞留队尾的 Full 块沦为隐式失效 KV。</text>
      </svg>
    `
  },
  {
    id: 'sglang_static',
    group: 'engine',
    short: 'SGLang 静态分池',
    dot: '#64748b',
    badge: '固定配比 · 独立 LRU',
    badgeClass: '',
    title: 'SGLang 默认静态分池（Static Pool + Independent LRU）',
    phys: '启动时按固定比例将 HBM 物理硬切为两个独立显存池（Full Pool 与 Mamba/SWA Pool），边界永久锁死不可互借。',
    logic: '共享一棵逻辑 UnifiedRadixCache，但 Full 使用可淘汰叶节点最小堆，SWA/Mamba 各自维护独立 UnifiedLRUList；谁缺空间就只淘汰自己池子。',
    scope: '所有 Hybrid 模型默认模式（未开启 --enable-unified-memory）。',
    code: ['allocator/swa.py (SWATokenToKVPoolAllocator)', 'allocator/mamba.py (MambaSlotAllocator)', 'unified_radix_cache.py (evict_pool_shortfalls)'],
    flaws: [
      '严重显存孤岛：Qwen3.8 静态预留 266 个 Mamba 槽（38.3 GB）在 level=2 下仅用 <10%；Gemma-4 默认 ratio=0.8 把 88.9% 显存（36 GB/卡）锁死给 SWA，Full 仅剩 471K tokens。',
      '端到端尾延迟翻倍：Qwen3.8 静态池 TTFT P90 达 158–160s（统一池仅 64–70s）；Gemma-4 S1 TTFT P90 高达 192s、命中率跌至 25.9%。',
      '人工调优脆弱：即使 Gemma-4 手工调到 ratio=0.10（S2），SWA 吃紧后仍产生 2,010 次内部墓碑与 36.5% 峰值失效 Full KV，换模型/负载即失效。'
    ],
    drawSvg: () => `
      <svg viewBox="0 0 680 330" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="diagRed1" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="var(--zombie-soft)"/>
            <line x1="0" y1="0" x2="0" y2="8" stroke="var(--zombie)" stroke-width="2.5"/>
          </pattern>
        </defs>
        <!-- Layer 1: Logical Tree & Queues -->
        <text x="16" y="22" font-size="12" font-weight="700" fill="var(--text-muted)">逻辑淘汰层：同一前缀树，但各组件队列完全隔离</text>
        <rect x="16" y="34" width="305" height="106" rx="10" fill="var(--full-soft)" stroke="var(--full-border)" stroke-width="1.5"/>
        <text x="30" y="56" font-size="13" font-weight="700" fill="var(--full)">Full KV 叶节点最小堆</text>
        <text x="30" y="76" font-size="12" fill="var(--text-secondary)">· 只能从叶子向上整叶删除</text>
        <text x="30" y="95" font-size="12" fill="var(--text-secondary)">· 按 last_access_time (LRU) 排序</text>
        <text x="30" y="114" font-size="12" fill="var(--zombie)" font-weight="600">· Full 池太小 → 高频驱逐长上下文</text>

        <rect x="359" y="34" width="305" height="106" rx="10" fill="var(--swa-soft)" stroke="var(--swa-border)" stroke-width="1.5"/>
        <text x="373" y="56" font-size="13" font-weight="700" fill="var(--swa)">Aux 独立 LRU 链表（SWA / Mamba）</text>
        <text x="373" y="76" font-size="12" fill="var(--text-secondary)">· 独立 UnifiedLRUList，含内部节点</text>
        <text x="373" y="95" font-size="12" fill="var(--text-secondary)">· 可单独置 None（制造内部墓碑）</text>
        <text x="373" y="114" font-size="12" fill="var(--tomb)" font-weight="600">· 不与 Full 比较价值，也不联动回收</text>

        <line x1="168" y1="140" x2="168" y2="178" stroke="var(--full)" stroke-width="2" stroke-dasharray="4 3"/>
        <line x1="511" y1="140" x2="511" y2="178" stroke="var(--swa)" stroke-width="2" stroke-dasharray="4 3"/>

        <!-- Layer 2: Physical HBM -->
        <text x="16" y="174" font-size="12" font-weight="700" fill="var(--text-muted)">物理显存层：启动时按静态比例硬切（以 Gemma-4 默认 ratio=0.8 为例，40.5 GB/卡）</text>
        <rect x="16" y="188" width="648" height="84" rx="10" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.5"/>
        <!-- Full static region (11.1%) -->
        <rect x="18" y="190" width="96" height="80" rx="8" fill="var(--full)"/>
        <text x="66" y="222" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">Full 11%</text>
        <text x="66" y="240" text-anchor="middle" font-size="11" fill="#dbeafe">4.5 GB 爆满</text>
        <text x="66" y="256" text-anchor="middle" font-size="10.5" fill="#fff">471K tok</text>

        <!-- Hard wall -->
        <line x1="116" y1="180" x2="116" y2="282" stroke="var(--zombie)" stroke-width="4"/>
        <rect x="122" y="196" width="112" height="22" rx="5" fill="var(--zombie)"/>
        <text x="178" y="211" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">硬边界锁死不可借</text>

        <!-- SWA used (16% of 89%) -->
        <rect x="118" y="224" width="90" height="46" rx="6" fill="var(--swa)"/>
        <text x="163" y="244" text-anchor="middle" font-size="11.5" font-weight="700" fill="#fff">SWA 实占</text>
        <text x="163" y="260" text-anchor="middle" font-size="11" fill="#ccfbf1">~61K (16%)</text>

        <!-- SWA idle waste -->
        <rect x="214" y="194" width="444" height="72" rx="7" fill="none" stroke="var(--text-muted)" stroke-width="1.5" stroke-dasharray="6 4"/>
        <text x="436" y="226" text-anchor="middle" font-size="14" font-weight="700" fill="var(--text-muted)">闲置浪费的静态 Aux 预留空间（~30 GB/卡 · 利用率仅 10%–16%）</text>
        <text x="436" y="248" text-anchor="middle" font-size="12" fill="var(--text-muted)">Full 池极度饥饿频繁换出，但无法借用右侧 1 字节显存</text>

        <!-- Bottom summary -->
        <rect x="16" y="288" width="648" height="32" rx="8" fill="var(--zombie-soft)" stroke="var(--zombie-border)"/>
        <text x="340" y="308" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--zombie)">实测结果：Gemma-4 S1 命中率仅 25.9%（TTFT P90 192s）；Qwen3.8 G1-L2 TTFT P90 达 158s</text>
      </svg>
    `
  },
  {
    id: 'jenga',
    group: 'papers',
    short: 'Jenga 两级 LCM',
    dot: '#d97706',
    badge: 'LCM 两级页表 · 三接口前缀缓存',
    badgeClass: 'tomb',
    title: 'Jenga（LCM 两级分配器 + page-layer 布局 + 三接口前缀缓存）',
    phys: '提出两级内存分配器：底层按各层小页尺寸的最小公倍数（LCM）划分全局 Large Page（如 LCM(256, 384)=768B；Jamba 最大 84×），各层定制分配器再切分为 Small Page；将物理布局由 layer-page 翻转为 page-layer，使每个小页连续且零 CUDA Kernel 改动，并配合 Request-Aware 绑定抑制大页内部碎片（Ministral KV 浪费率由 38.2% 降至 0.04%）。',
    logic: '抽象 LayerSupportsPrefixCache 三接口：① update_last_access() 对同请求跨层赋统一时间戳（SWA 只更新滑窗内 token，窗外优先淘汰）；② set_prefix_length() 在同时间戳下按前缀长度对齐尾端淘汰；③ get_possible_prefix() 求各层合法命中前缀交集（Mamba 固定每 512 token 存一次）。大页按内部小页 max 时间戳 LRU 回收，按 5 步优先级分配（本请求空小页 → 空大页 → 驱逐大页 → 借空小页 → 兜底驱逐本类型小页）。',
    scope: 'SWA / Mamba / VLM 视觉缓存 / 投机解码多模型（论文原型基于 vLLM v0.6.3/0.6.4，~4,000 行 Python，均提速 1.80×；注：vLLM v1 后来未沿用两级 LCM 大页，改回调整 block_size 对齐单页大小）。',
    code: ['arXiv:2503.18292 (§4 LCM Allocator + page-layer)', '§5.1-5.3 LayerSupportsPrefixCache (3 APIs)', '§5.4 5-Step LCM Page Table Eviction'],
    flaws: [
      '单类型大页 + Step 5 兜底仍遗留失效滞留 Full KV：每个 Large Page 仅切分给单一层类型；当 Aux 吃紧触发 Step 3（驱逐某大页）或 Step 5（驱逐本类型小页）时，不会级联回收失去可达性的配对 Full KV 小页。',
      '时间戳对齐未建模极端字节不对称：§5.1 以“每大页 1 小页”简化模型推导均衡淘汰，未将 10×（SWA）或 2,349×（Mamba）的显存占用代价 ΔB 引入跨层比价。',
      'Mamba 仅做固定 512 步长且缺乏前缀树拓扑感知：不感知前缀树分叉点与扇出（fan-out），无法区分高复用枢纽与一次性叶子（论文亦明确留待结合 Marconi 等算法改进）。',
      '前缀缓存评测负载偏“整篇文档末尾多问”（arXiv-QA）：共享前缀均位于文章尾部，提前删窗外 SWA 总能受益；但在多轮 Agent 中段频繁分叉场景下，提前删窗外 SWA 与跨层不对称淘汰耦合会被放大。'
    ],
    drawSvg: () => `
      <svg viewBox="0 0 680 330" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="diagRedJenga" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#ef4444"/>
            <line x1="0" y1="0" x2="0" y2="8" stroke="#991b1b" stroke-width="3"/>
          </pattern>
        </defs>

        <!-- Top-left: Two-level LCM + page-layer -->
        <text x="16" y="20" font-size="11.5" font-weight="700" fill="var(--text-muted)">§4 两级 LCM 分配器 + page-layer 连续布局</text>
        <rect x="16" y="28" width="322" height="128" rx="10" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.5"/>

        <!-- Large Pages -->
        <rect x="26" y="38" width="102" height="26" rx="6" fill="var(--swa)" />
        <text x="77" y="55" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff">Large P0 (768)</text>
        <rect x="134" y="38" width="102" height="26" rx="6" fill="var(--full)" />
        <text x="185" y="55" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff">Large P1 (768)</text>
        <rect x="242" y="38" width="86" height="26" rx="6" fill="var(--surface)" stroke="var(--border-strong)" stroke-dasharray="4 3"/>
        <text x="285" y="55" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--text-muted)">Free P2</text>

        <!-- Small pages under P0 (3 x 256) -->
        <rect x="26" y="72" width="32" height="24" rx="4" fill="var(--swa-soft)" stroke="var(--swa)" stroke-width="1.3"/>
        <text x="42" y="88" text-anchor="middle" font-size="10" font-weight="700" fill="var(--swa)">256</text>
        <rect x="61" y="72" width="32" height="24" rx="4" fill="var(--swa-soft)" stroke="var(--swa)" stroke-width="1.3"/>
        <text x="77" y="88" text-anchor="middle" font-size="10" font-weight="700" fill="var(--swa)">256</text>
        <rect x="96" y="72" width="32" height="24" rx="4" fill="var(--swa-soft)" stroke="var(--swa)" stroke-width="1.3"/>
        <text x="112" y="88" text-anchor="middle" font-size="10" font-weight="700" fill="var(--swa)">256</text>

        <!-- Small pages under P1 (2 x 384) -->
        <rect x="134" y="72" width="49" height="24" rx="4" fill="var(--full-soft)" stroke="var(--full)" stroke-width="1.3"/>
        <text x="158.5" y="88" text-anchor="middle" font-size="10" font-weight="700" fill="var(--full)">384</text>
        <rect x="187" y="72" width="49" height="24" rx="4" fill="var(--full-soft)" stroke="var(--full)" stroke-width="1.3"/>
        <text x="211.5" y="88" text-anchor="middle" font-size="10" font-weight="700" fill="var(--full)">384</text>

        <!-- Request-aware tag -->
        <rect x="242" y="72" width="86" height="24" rx="4" fill="var(--good-soft)" stroke="var(--good)"/>
        <text x="285" y="88" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--good)">Req-Aware 绑定</text>

        <!-- page-layer summary inside box -->
        <rect x="26" y="104" width="302" height="44" rx="6" fill="var(--surface)" stroke="var(--border)"/>
        <text x="36" y="121" font-size="10.5" font-weight="700" fill="var(--text)">page-layer：先分页再分层 · 零 CUDA Kernel 改动</text>
        <text x="36" y="139" font-size="10.5" fill="var(--text-secondary)" class="mono">ptr + page_size_exec + pageid_exec → 复用 Kernel</text>

        <!-- Top-right: Prefix-Subset Evictor 3 APIs + 5 steps -->
        <text x="350" y="20" font-size="11.5" font-weight="700" fill="var(--text-muted)">§5 Prefix-Subset Evictor（三接口 + 5 步回收）</text>
        <rect x="350" y="28" width="314" height="128" rx="10" fill="var(--tomb-soft)" stroke="var(--tomb)" stroke-width="1.5"/>

        <rect x="360" y="38" width="294" height="22" rx="5" fill="var(--surface)" stroke="var(--border)"/>
        <text x="368" y="53" font-size="10.5" font-weight="700" fill="var(--full)" class="mono">update_last_access()</text>
        <text x="506" y="53" font-size="10.5" fill="var(--text-secondary)">统一时间 · SWA 跳窗外</text>

        <rect x="360" y="64" width="294" height="22" rx="5" fill="var(--surface)" stroke="var(--border)"/>
        <text x="368" y="79" font-size="10.5" font-weight="700" fill="var(--linear)" class="mono">set_prefix_length()</text>
        <text x="506" y="79" font-size="10.5" fill="var(--text-secondary)">同时间按长度对齐淘汰</text>

        <rect x="360" y="90" width="294" height="22" rx="5" fill="var(--surface)" stroke="var(--border)"/>
        <text x="368" y="105" font-size="10.5" font-weight="700" fill="var(--swa)" class="mono">get_possible_prefix()</text>
        <text x="506" y="105" font-size="10.5" fill="var(--text-secondary)">各层合法前缀求交集</text>

        <rect x="360" y="118" width="294" height="28" rx="5" fill="var(--bg-subtle)" stroke="var(--tomb)"/>
        <text x="507" y="136" text-anchor="middle" font-size="10" font-weight="700" fill="var(--tomb)">§5.4: 本Req空小页→空大页→LRU大页→借小页→兜底小页</text>

        <!-- Middle: Single-type Large Page slab coupling gap -->
        <text x="16" y="175" font-size="11.5" font-weight="700" fill="var(--text-muted)">跨层盲区：每个 LCM 大页只切给单一层类型，驱逐 Aux 大页/小页时不级联清理配对 Full KV</text>
        <rect x="16" y="184" width="648" height="54" rx="9" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>

        <rect x="22" y="190" width="182" height="42" rx="7" fill="var(--tomb-soft)" stroke="var(--tomb)" stroke-width="1.6" stroke-dasharray="5 3"/>
        <text x="113" y="208" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--tomb)">Aux 大页 (SWA/Mamba)</text>
        <text x="113" y="224" text-anchor="middle" font-size="10.5" fill="var(--text-secondary)">Step 3 / Step 5 触发驱逐</text>

        <path d="M 208 211 L 264 211" stroke="var(--zombie)" stroke-width="2" stroke-dasharray="4 2"/>
        <polygon points="268,211 260,206 260,216" fill="var(--zombie)"/>
        <text x="236" y="203" text-anchor="middle" font-size="10" font-weight="700" fill="var(--zombie)">✗ 不联动</text>

        <rect x="272" y="190" width="188" height="42" rx="7" fill="url(#diagRedJenga)" stroke="var(--zombie)" stroke-width="1.5"/>
        <rect x="284" y="199" width="164" height="24" rx="5" fill="rgba(15,23,42,0.78)"/>
        <text x="366" y="215" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">滞留 Full 大页 → 失效 KV</text>

        <rect x="468" y="190" width="190" height="42" rx="7" fill="var(--full)"/>
        <text x="563" y="208" text-anchor="middle" font-size="11.5" font-weight="700" fill="#fff">有效 Full 大页</text>
        <text x="563" y="224" text-anchor="middle" font-size="10.5" fill="#dbeafe">无 ΔB 比价 · 无树扇出感知</text>

        <!-- Bottom comparison summary -->
        <rect x="16" y="250" width="648" height="68" rx="10" fill="var(--tomb-soft)" stroke="var(--tomb)"/>
        <text x="30" y="272" font-size="12.5" font-weight="700" fill="var(--tomb)">定位对照：Jenga 攻克了异构物理碎片（浪费 38.2% → 0.04%，均提速 1.80×），但逻辑耦合仍留盲区</text>
        <text x="30" y="292" font-size="11.5" fill="var(--text)">1. 大页单类型切分 + 纯时间戳无 ΔB 权重 → 面对 10×/2,349× 极端体积不对称与中段分叉仍遗留失效 KV 且缺扇出保护。</text>
        <text x="30" y="309" font-size="11.5" fill="var(--text)">2. 生产版 vLLM v1 后来弃用两级 LCM 大页，改回调整 block_size 对齐单页大小（即 Jenga §4.4 所评 MAX 路线）。</text>
      </svg>
    `
  },
  {
    id: 'sglang_unified_lru',
    group: 'engine',
    short: 'SGLang 动态池 + LRU',
    dot: '#dc2626',
    badge: 'ChainAllocator · short 优先（恶性循环）',
    badgeClass: 'zombie',
    title: 'SGLang 动态共享池 + 默认 LRU（ChainAllocator + short-first _reclaim）',
    phys: '开启 --enable-unified-memory：底层用 KVArena + ChainAllocator 构建双端对向生长字节池（Aux 向上生长 ↑，Full 向下生长 ↓），物理边界可动态移动。',
    logic: '进入稳态填满后，_reclaim() 严格按固定 4 阶段顺序逐池淘汰：Stage 1: short（先自砍当前报空间不足的池子）→ Stage 2: FULL → Stage 3: STATE → Stage 4: WINDOW，完全不跨池比价！',
    scope: 'SGLang 2026 开启 --enable-unified-memory 时的默认淘汰策略（适用于 Linear 和 SWA）。',
    code: ['kv/build.py (KVArena + ChainAllocator)', 'unified_radix_cache.py#L1011-L1055 (_reclaim)', 'kv/alloc/chain.py#L725-L743 (_units_fit_on)'],
    flaws: [
      '棘轮自噬锁死（隐式分区）：Gemma-4 一次 8K chunk 需 800 MiB SWA vs 80 MiB Full → 剩余空隙小但 >80 MiB 时只有 SWA 进 short → 强迫 SWA 先把自己删光，绝不动旁边的 Full！',
      '删 Aux 不联动收割 Full：每次删内部 Aux 只置 None（墓碑），失去锚点的 Full KV 纹丝不动，反向挤压 Aux 空间，形成正反馈恶性循环。',
      '实测灾难：Gemma-4 S3 失效 Full KV 滚雪球至 98.42%（365 万 tok），SWA 被压到 22K，命中率跌至 14.37%（白盒有效 6.83%），吞吐暴跌 12×；Qwen3.8 G3-L3 失效 KV 峰值达 42.66%！'
    ],
    drawSvg: () => `
      <svg viewBox="0 0 680 330" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="diagRed3" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#ef4444"/>
            <line x1="0" y1="0" x2="0" y2="8" stroke="#991b1b" stroke-width="3"/>
          </pattern>
        </defs>
        <text x="16" y="22" font-size="12" font-weight="700" fill="var(--text-muted)">逻辑淘汰层：_reclaim() 写死 4 阶段顺序，绝不跨池比较</text>

        <!-- 4 stages -->
        <rect x="16" y="34" width="176" height="62" rx="8" fill="var(--zombie-soft)" stroke="var(--zombie)" stroke-width="2"/>
        <text x="104" y="56" text-anchor="middle" font-size="12.5" font-weight="800" fill="var(--zombie)">Stage 1: short</text>
        <text x="104" y="74" text-anchor="middle" font-size="11" fill="var(--text)">谁缺空间先狂删自己</text>
        <text x="104" y="89" text-anchor="middle" font-size="10.5" fill="var(--zombie)" font-weight="700">800MB SWA 必然先触发!</text>

        <path d="M 194 65 L 214 65" stroke="var(--text-muted)" stroke-width="2"/>
        <polygon points="219,65 211,60 211,70" fill="var(--text-muted)"/>

        <rect x="222" y="34" width="130" height="62" rx="8" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>
        <text x="287" y="58" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--full)">Stage 2: FULL</text>
        <text x="287" y="78" text-anchor="middle" font-size="11" fill="var(--text-muted)">short 删光才轮到</text>

        <path d="M 354 65 L 374 65" stroke="var(--text-muted)" stroke-width="2"/>
        <polygon points="379,65 371,60 371,70" fill="var(--text-muted)"/>

        <rect x="382" y="34" width="130" height="62" rx="8" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>
        <text x="447" y="58" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--linear)">Stage 3: STATE</text>
        <text x="447" y="78" text-anchor="middle" font-size="11" fill="var(--text-muted)">Mamba / GDN 槽</text>

        <path d="M 514 65 L 534 65" stroke="var(--text-muted)" stroke-width="2"/>
        <polygon points="539,65 531,60 531,70" fill="var(--text-muted)"/>

        <rect x="542" y="34" width="122" height="62" rx="8" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>
        <text x="603" y="58" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--swa)">Stage 4: WIN</text>
        <text x="603" y="78" text-anchor="middle" font-size="11" fill="var(--text-muted)">SWA 窗口</text>

        <!-- Physical ChainAllocator -->
        <text x="16" y="124" font-size="12" font-weight="700" fill="var(--text-muted)">物理层（ChainAllocator 双端对向生长）在稳态下被棘轮推死（Gemma-4 S3 实测）</text>
        <rect x="16" y="136" width="648" height="72" rx="10" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.5"/>

        <!-- SWA tiny 6% -->
        <rect x="18" y="138" width="44" height="68" rx="7" fill="var(--swa)"/>
        <text x="40" y="168" text-anchor="middle" font-size="10.5" font-weight="800" fill="#fff">SWA</text>
        <text x="40" y="185" text-anchor="middle" font-size="10" fill="#ccfbf1">22K</text>

        <!-- Ratchet arrow pushing left -->
        <path d="M 110 172 L 66 172" stroke="#fff" stroke-width="3"/>
        <polygon points="62,172 72,166 72,178" fill="#fff"/>

        <!-- Invalidated Full KV 90% -->
        <rect x="64" y="138" width="560" height="68" rx="4" fill="url(#diagRed3)" class="zombie-pulse"/>
        <text x="344" y="168" text-anchor="middle" font-size="14" font-weight="800" fill="#fff">失效滞留 Full KV 滚雪球占满整池：峰值 98.42%（365 万 tokens · 35.8 GB）</text>
        <text x="344" y="189" text-anchor="middle" font-size="12" fill="#fee2e2">← 删 SWA 不收割 Full，新 Full 继续吞并边界，把 SWA 挤到死角 ←</text>

        <!-- Live Full tiny -->
        <rect x="626" y="138" width="36" height="68" rx="6" fill="var(--full)"/>
        <text x="644" y="175" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">2%</text>

        <!-- Feedback loop diagram -->
        <rect x="16" y="226" width="648" height="92" rx="10" fill="var(--surface)" stroke="var(--zombie-border)" stroke-width="1.5"/>
        <text x="32" y="249" font-size="13" font-weight="800" fill="var(--zombie)">正反馈恶性循环（Invalidated KV Positive Feedback Loop）</text>
        <text x="32" y="272" font-size="12.5" fill="var(--text)">① 8K Chunk 申请 800MB SWA → 仅 SWA 进 short → ② 疯狂删内部 SWA 留墓碑（不删 Full）</text>
        <text x="32" y="292" font-size="12.5" fill="var(--text)">→ ③ 失去锚点的 Full 变为失效 KV 仍占显存，继续挤压 SWA → ④ 子请求命中墓碑全量重算 → 吞吐崩塌 12×</text>
        <text x="32" y="310" font-size="11.5" fill="var(--text-muted)">配对复现（61 条完全相同请求）：S3 命中仅 58.95% / 中位延迟 242s；S4 79.33% / 12.6s（快 19.3×）。</text>
      </svg>
    `
  },
  {
    id: 'sglang_state_cost',
    group: 'papers',
    short: 'FlashStates (state_cost)',
    dot: '#7c3aed',
    badge: '仅 Linear 单池 · 忽略扇出与字节比',
    badgeClass: 'linear',
    title: 'FlashStates · 以 SGLang 的 state_cost 策略为例',
    phys: '物理层可搭配静态池或 ChainAllocator；外层 _reclaim() 依然是写死的 [short, FULL, STATE] 顺序。',
    logic: '仅挂在 MambaComponent 内部：用 min-heap 按 priority = watermark_stamp + restore_cost(prev_ckpt → v) 排序，保留重算跨度大的 Mamba 节点；Full KV 仍退回普通 LRU，SWA 完全不生效。',
    scope: '仅 Linear / Mamba / GDN / KDA 模型有效（SWA 模型开启后自动退化为普通 LRU）。',
    code: ['evict_policy.py#L85-L119 (StateCostStrategy)', 'unified_cache/components/mamba.py#L682-L784 (_cost_pop)', 'unified_radix_cache.py#L1041-L1055 (外层仍按池硬砍)'],
    flaws: [
      '无子树扇出（Fan-out）感知：按单链跨度算 restore_cost，在 Qwen3.8 G4-L3 上误删深度 33.8K 的高共享分支 Mamba 节点，6 秒和 17 秒后连坑两条子请求（命中归零）。',
      '无显存分母 ΔB 且无法跨池比价：只管 Mamba 单池，无法权衡“删 1 个 147 MB 共享 Mamba 节点 vs 删旁边冷掉的 2,349 个 Full KV token”。',
      '无法迁移到 SWA：SWA 是变长节点 + 连续 W 窗口语义（删中段代价≈0、删尾窗代价=整链），FlashStates 的等大单点检查点假设在 SWA 上根本不成立。',
      '同样不联动收割失效 Full KV：G4-L3 仍出现 508–608 次内部墓碑与 11.07%（131K tokens）峰值失效 KV。'
    ],
    drawSvg: () => `
      <svg viewBox="0 0 680 330" xmlns="http://www.w3.org/2000/svg">
        <text x="16" y="22" font-size="12" font-weight="700" fill="var(--text-muted)">FlashStates (state_cost) 逻辑结构：仅优化 Linear 单池内部，外层与 Full/SWA 完全割裂</text>

        <!-- Outer Reclaim Box -->
        <rect x="16" y="34" width="648" height="44" rx="8" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>
        <text x="340" y="61" text-anchor="middle" font-size="12.5" font-weight="700" fill="var(--text)">外层 _reclaim() 仍是硬编码顺序：short → FULL → STATE（Mamba 缺槽必先砍 Mamba，不与 Full 比价）</text>

        <!-- Left: Full Pool -->
        <rect x="16" y="92" width="198" height="140" rx="10" fill="var(--full-soft)" stroke="var(--full-border)"/>
        <text x="30" y="114" font-size="13" font-weight="700" fill="var(--full)">Full KV（未接入）</text>
        <text x="30" y="136" font-size="12" fill="var(--text-secondary)">· 退回普通叶节点 LRU</text>
        <text x="30" y="156" font-size="12" fill="var(--text-secondary)">· 与 Mamba 无统一标尺</text>
        <text x="30" y="176" font-size="12" fill="var(--zombie)" font-weight="600">· Mamba 被删后遗留</text>
        <text x="30" y="194" font-size="12" fill="var(--zombie)" font-weight="600">  131K 失效 Full KV</text>
        <text x="30" y="218" font-size="11" fill="var(--text-muted)" class="mono">get_priority = last_access</text>

        <!-- Middle: Mamba StateCost -->
        <rect x="228" y="92" width="244" height="140" rx="10" fill="var(--linear-soft)" stroke="var(--linear)" stroke-width="2"/>
        <text x="242" y="114" font-size="13" font-weight="800" fill="var(--linear)">Mamba / GDN（state_cost）</text>
        <text x="242" y="135" font-size="11.5" fill="var(--text)" class="mono">score = stamp + cost(prev→v)</text>
        <text x="242" y="156" font-size="12" fill="var(--text-secondary)">· 假设所有槽等大（无分母 ΔB）</text>
        <text x="242" y="175" font-size="12" fill="var(--zombie)" font-weight="700">· 盲区：fanout 永远按 1 算！</text>
        <text x="242" y="194" font-size="12" fill="var(--text)">  → 误删 33.8K 共享分支节点</text>
        <text x="242" y="214" font-size="12" fill="var(--zombie)">  → 6s / 17s 后连坑两条子请求</text>

        <!-- Right: SWA Pool -->
        <rect x="486" y="92" width="178" height="140" rx="10" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-dasharray="5 4"/>
        <text x="500" y="114" font-size="13" font-weight="700" fill="var(--text-muted)">SWA 窗口（不支持）</text>
        <text x="500" y="138" font-size="12" fill="var(--text-muted)">· 代码未挂载</text>
        <text x="500" y="158" font-size="12" fill="var(--text-muted)">· 节点变长（缺 ΔB）</text>
        <text x="500" y="178" font-size="12" fill="var(--text-muted)">· 连续 W 窗语义不兼容</text>
        <text x="500" y="202" font-size="12" fill="var(--zombie)" font-weight="600">→ 退回 S3 恶性循环</text>

        <!-- Bottom comparison -->
        <rect x="16" y="248" width="648" height="70" rx="10" fill="var(--tomb-soft)" stroke="var(--tomb-border)"/>
        <text x="32" y="271" font-size="13" font-weight="700" fill="var(--tomb)">Qwen3.8-27B 实测表现：比 unified_lru 好，但未根治跨 Cache 耦合问题</text>
        <text x="32" y="292" font-size="12" fill="var(--text)">· G4-L3 是 Qwen3.8 最强基线（TTFT P90 64.3s），但 EVICTED_TOMBSTONE 仍占失配 76.2%（112K tok）。</text>
        <text x="32" y="309" font-size="12" fill="var(--text)">· 6 次 Ghost Regret 全都是 was_leaf=False 的内部共享节点被 state_cost 误删所致。</text>
      </svg>
    `
  },
  {
    id: 'sglang_joint_lru',
    group: 'engine',
    short: 'SGLang Joint LRU',
    dot: '#0d9488',
    badge: '仅单窗口 SWA · 纯时间戳混排',
    badgeClass: 'swa',
    title: 'SGLang 动态池 + Joint LRU（--radix-eviction-policy joint_lru）',
    phys: '物理层同样是 KVArena + ChainAllocator 双端共享字节池（Full ↓ + SWA ↑），且需开启 compaction。',
    logic: '绕过 4 阶段硬砍顺序！把所有可淘汰 Full 叶子和 SWA 节点（含内部节点）倒进同一个最小堆，纯粹按访问时间戳 (time, comp_type) 混排淘汰，够了就停。',
    scope: '源码硬编码限制：仅限单窗口 SWA 且无 Linear 状态（families.count(TREE_WINDOW)==1 and TREE_STATE not in families）。',
    code: ['unified_tree_core_interface.py#L172-L195 (uses_joint_lru)', 'unified_tree_core.py#L1853-L1912 (start_joint_eviction)', 'unified_radix_cache.py#L1541-L1586 (_evict_by_joint_lru)'],
    flaws: [
      '成功止住 S3 正反馈恶化（Gemma-4 S4 TTFT P50 1.43s 最优，命中率 79.33%），因为冷 Full 叶子能与 SWA 一起排队被回收。',
      '显式禁用 Linear/Mamba 模型，无法与 FlashStates 统一：碰到 KDA/GDN/Mamba 或多窗口直接失效回退到默认 LRU。',
      '纯时间戳盲视 10:1 字节差与扇出：不优先清理代价≈0 的中段冗余 SWA，却可能误删 fanout=20 的热点分支窗口；且剥离 SWA 时硬编码 collapse_leaves=False，仍产生 2,980 次内部墓碑和 12.8%（208K）峰值失效 KV。',
      '高水位 ITL 尾部卡顿：S4 平均 ITL 飙至 933.8 ms，输出吞吐（31.7 tok/s）反落后于调优静态池 S2（51.0 tok/s）。'
    ],
    drawSvg: () => `
      <svg viewBox="0 0 680 330" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="diagRed5" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#ef4444"/>
            <line x1="0" y1="0" x2="0" y2="8" stroke="#991b1b" stroke-width="3"/>
          </pattern>
        </defs>
        <text x="16" y="22" font-size="12" font-weight="700" fill="var(--text-muted)">Joint LRU 逻辑层：打破了 short 优先硬砍，但用“原始时间戳”做唯一标尺</text>

        <!-- Unified Timestamp Heap -->
        <rect x="16" y="34" width="440" height="122" rx="10" fill="var(--swa-soft)" stroke="var(--swa)" stroke-width="2"/>
        <text x="32" y="57" font-size="13.5" font-weight="800" fill="var(--swa)">混合时间戳最小堆 Min-Heap (key = last_access_time)</text>
        <!-- Items in heap -->
        <rect x="32" y="70" width="94" height="44" rx="6" fill="var(--full)"/>
        <text x="79" y="89" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">Full 叶子</text>
        <text x="79" y="105" text-anchor="middle" font-size="10.5" fill="#dbeafe">t=102s · 10K</text>

        <rect x="134" y="70" width="102" height="44" rx="6" fill="var(--swa)"/>
        <text x="185" y="89" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">SWA 内部节点</text>
        <text x="185" y="105" text-anchor="middle" font-size="10.5" fill="#ccfbf1">t=105s · fan=20</text>

        <rect x="244" y="70" width="96" height="44" rx="6" fill="var(--full)"/>
        <text x="292" y="89" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">Full 叶子</text>
        <text x="292" y="105" text-anchor="middle" font-size="10.5" fill="#dbeafe">t=118s · 200K</text>

        <rect x="348" y="70" width="96" height="44" rx="6" fill="var(--swa)"/>
        <text x="396" y="89" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">冗余中段 SWA</text>
        <text x="396" y="105" text-anchor="middle" font-size="10.5" fill="#ccfbf1">t=140s · 代价≈0</text>

        <text x="32" y="142" font-size="11.5" fill="var(--text)">堆顶弹出 SWA 时强制 <tspan class="mono" font-weight="700">collapse_leaves=False</tspan>（只剥 SWA、绝不联动删 Full → 仍留失效 KV）</text>

        <!-- Disabled Linear Box -->
        <rect x="472" y="34" width="192" height="122" rx="10" fill="var(--bg-subtle)" stroke="var(--zombie-border)" stroke-dasharray="5 4"/>
        <text x="488" y="57" font-size="13" font-weight="700" fill="var(--zombie)">Linear / GDN 禁用</text>
        <text x="488" y="80" font-size="11.5" fill="var(--text-secondary)" class="mono">TREE_STATE not in</text>
        <text x="488" y="96" font-size="11.5" fill="var(--text-secondary)" class="mono">  families</text>
        <text x="488" y="122" font-size="12" fill="var(--text-muted)">· Qwen3.8 / GLM-5.3 /</text>
        <text x="488" y="140" font-size="12" fill="var(--text-muted)">  多窗口 SWA 均不生效</text>

        <!-- ChainAllocator Balanced-ish -->
        <text x="16" y="180" font-size="12" font-weight="700" fill="var(--text-muted)">物理层：止住了 98% 正反馈恶化，但仍残留 ~10–13% 失效 KV 与高水位 ITL 抖动</text>
        <rect x="16" y="190" width="648" height="54" rx="9" fill="var(--bg-subtle)" stroke="var(--border-strong)"/>
        <rect x="18" y="192" width="248" height="50" rx="7" fill="var(--swa)"/>
        <text x="142" y="221" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">SWA 约 165K–213K tokens (~45%)</text>
        <rect x="268" y="192" width="66" height="50" fill="url(#diagRed5)"/>
        <text x="301" y="221" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff">失效~12%</text>
        <rect x="336" y="192" width="326" height="50" rx="7" fill="var(--full)"/>
        <text x="499" y="221" text-anchor="middle" font-size="12" font-weight="700" fill="#fff">有效 Full KV 约 2.07M–3.24M tokens</text>

        <!-- Summary -->
        <rect x="16" y="258" width="648" height="60" rx="10" fill="var(--full-soft)" stroke="var(--full-border)"/>
        <text x="32" y="281" font-size="12.5" font-weight="700" fill="var(--full)">Gemma-4 S4 实测双面性：TTFT 全场最优，但吞吐与尾 ITL 输给人工静态池 S2</text>
        <text x="32" y="302" font-size="12" fill="var(--text)">TTFT Avg 13.38s / P50 1.43s（全场第一），但 2,980 次内部墓碑 + 高水位全池 95% 拥塞使输出吞吐仅 31.7 tok/s（S2 为 51.0）。</text>
      </svg>
    `
  },
  {
    id: 'deepseek_v41',
    group: 'papers',
    short: 'DeepSeek V4.1 特化',
    dot: '#059669',
    badge: '下标强绑定 + Bounded Replay',
    badgeClass: 'good',
    title: '对照：DeepSeek V4 / V4.1 架构特化路径（非通用解法）',
    phys: '压缩池（c4 / c128 / Indexer）不独立做 LRU，而是用 slot = full_loc // ratio 与主 KV 页下标强绑定、同生共死。',
    logic: '针对其极短滑窗 SWA（W = 128 tokens），vLLM 与 SGLang 均直接关闭 SWA 的 prefix caching，改用 per-request ring + Bounded Replay（命中长前缀后只重算最后 128 个 token 恢复 SWA）。',
    scope: '仅依赖极短滑窗（W=128）且无长程递推状态的特定模型架构。',
    code: ['vllm: SlidingWindowManager.Params(bounded_replay=True)', 'sglang: deepseek_v4_memory_pool.py', 'sglang: dsv41_request_window.py'],
    flaws: [
      '为何不能取代通用 Hybrid 缓存管理？① 对于 Linear / GDN / KDA / Mamba，递推状态无法靠 Bounded Replay 局部恢复，缺失锚点必须退回到上一个检查点甚至 token 0 重算！',
      '② 对于大窗口高占比 SWA（如 Gemma-4 W=1024 且 25 层 SWA，或 Gemma-2 / Llama-4 W=4096–8192），多层的感受野扩张 R = 1 + L(W - 1) 使无损重放代价极高，不能像 W=128 那样忽略。',
      '这也说明：工业界正在用不同特化补丁绕开问题，而通用异构前缀缓存的耦合淘汰问题仍是真正的底层缺口。'
    ],
    drawSvg: () => `
      <svg viewBox="0 0 680 330" xmlns="http://www.w3.org/2000/svg">
        <text x="16" y="22" font-size="12" font-weight="700" fill="var(--text-muted)">DeepSeek V4 / V4.1 如何绕开跨池错位，以及为什么不能推广到主流 Linear / 长窗 SWA</text>

        <!-- Top: DSV4.1 mechanism -->
        <rect x="16" y="36" width="312" height="128" rx="10" fill="var(--good-soft)" stroke="var(--good)" stroke-width="1.5"/>
        <text x="32" y="60" font-size="13" font-weight="800" fill="var(--good)">① 压缩池下标强绑定（无独立 LRU）</text>
        <text x="32" y="84" font-size="12" fill="var(--text)">主 KV 页 index = loc</text>
        <text x="32" y="104" font-size="12" fill="var(--text)" class="mono">c4_slot   = loc // 4</text>
        <text x="32" y="122" font-size="12" fill="var(--text)" class="mono">c128_slot = loc // 128</text>
        <text x="32" y="146" font-size="12" fill="var(--text-secondary)">与主 KV 同分配、同淘汰，不会失步</text>

        <rect x="352" y="36" width="312" height="128" rx="10" fill="var(--good-soft)" stroke="var(--good)" stroke-width="1.5"/>
        <text x="368" y="60" font-size="13" font-weight="800" fill="var(--good)">② 超短 SWA (W=128) → Bounded Replay</text>
        <text x="368" y="84" font-size="12" fill="var(--text)">SWA 退出 Prefix Cache，不持久化</text>
        <text x="368" y="105" font-size="12" fill="var(--text)">复用长前缀后只重跑末尾 128 tokens</text>
        <text x="368" y="126" font-size="12" fill="var(--text)">即可重建 SWA 状态（重算代价极小）</text>
        <text x="368" y="148" font-size="11.5" fill="var(--good)" font-weight="700">✓ 架构特化绕过了 W=128 缓存错位</text>

        <!-- Bottom: Why it fails for mainstream hybrids -->
        <rect x="16" y="182" width="648" height="134" rx="10" fill="var(--surface)" stroke="var(--zombie-border)" stroke-width="1.5"/>
        <text x="32" y="206" font-size="13.5" font-weight="800" fill="var(--zombie)">为什么 Bounded Replay 救不了主流 Hybrid 家族？</text>
        <rect x="32" y="220" width="298" height="82" rx="8" fill="var(--linear-soft)" stroke="var(--linear-border)"/>
        <text x="46" y="242" font-size="12.5" font-weight="700" fill="var(--linear)">Linear / GDN / KDA / Mamba（长程递推）</text>
        <text x="46" y="262" font-size="12" fill="var(--text)">状态 S_t = f(S_{t-1}, x_t) 依赖完整历史，</text>
        <text x="46" y="280" font-size="12" fill="var(--text)">无法局部重放恢复！丢锚点 = 从上一个点</text>
        <text x="46" y="295" font-size="12" fill="var(--zombie)" font-weight="700">甚至 token 0 全量重算。</text>

        <rect x="348" y="220" width="300" height="82" rx="8" fill="var(--swa-soft)" stroke="var(--swa-border)"/>
        <text x="362" y="242" font-size="12.5" font-weight="700" fill="var(--swa)">大窗口 / 高占比 SWA（W = 1024 ~ 8192）</text>
        <text x="362" y="262" font-size="12" fill="var(--text)">跨 L 层精确恢复的感受野扩张：</text>
        <text x="362" y="281" font-size="12" fill="var(--text)" class="mono" font-weight="700">R_exact = 1 + L · (W - 1)</text>
        <text x="362" y="297" font-size="11.5" fill="var(--text-secondary)">Gemma-4 / Gemma-2 / Llama-4 必须缓存 SWA</text>
      </svg>
    `
  }
];

function initSchemeGroup(group) {
  const schemes = SCHEMES.filter(s => s.group === group.dataset.schemeGroup);
  group.insertAdjacentHTML('beforeend', `
    <div class="tab-strip" role="group"></div>
    <div class="arch-layout">
      <div class="diagram-stage">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;flex-wrap:wrap;">
          <strong class="scheme-title" style="font-size:14.5px;"></strong>
          <span class="pill"></span>
        </div>
        <div class="scheme-diagram"></div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:10px;padding-top:10px;border-top:1px solid var(--border);font-size:12px;color:var(--text-muted);">
          <span class="legend-item"><span class="swatch" style="background:var(--full);"></span>Full KV（有效可达）</span>
          <span class="legend-item"><span class="swatch" style="background:var(--linear);"></span>Linear/GDN 状态槽</span>
          <span class="legend-item"><span class="swatch" style="background:var(--swa);"></span>SWA 滑窗 KV</span>
          <span class="legend-item"><span class="swatch zombie-pat"></span>失效滞留 Full KV（不可达）</span>
          <span class="legend-item"><span class="swatch" style="background:var(--tomb);"></span>内部墓碑 / 提前释放</span>
        </div>
      </div>
      <div class="card card-pad info-stack"></div>
    </div>
  `);
  const controls = group.querySelector('.tab-strip');
  controls.setAttribute('aria-labelledby', group.getAttribute('aria-labelledby'));
  const panel = group.querySelector('.arch-layout');
  panel.id = group.id + '-panel';
  controls.innerHTML = schemes.map(s => `
    <button class="tab-btn" data-scheme="${s.id}" type="button" aria-controls="${panel.id}">
      <span class="tab-dot" style="background:${s.dot}"></span>${s.short}
    </button>
  `).join('');

  const buttons = controls.querySelectorAll('button');
  function selectScheme(scheme) {
    buttons.forEach(button => {
      const selected = button.dataset.scheme === scheme.id;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    renderSchemePanel(panel, scheme);
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => selectScheme(schemes[i])));
  selectScheme(schemes.find(s => s.id === group.dataset.initialScheme) || schemes[0]);
}

function renderSchemePanel(panel, s) {
  panel.querySelector('.scheme-title').textContent = s.title;
  const badge = panel.querySelector('.pill');
  badge.textContent = s.badge;
  badge.className = 'pill ' + s.badgeClass;
  panel.querySelector('.scheme-diagram').innerHTML = s.drawSvg();

  panel.querySelector('.info-stack').innerHTML = `
    <div class="info-box">
      <h4>物理显存机制</h4>
      <p>${s.phys}</p>
    </div>
    <div class="info-box">
      <h4>逻辑淘汰策略</h4>
      <p>${s.logic}</p>
    </div>
    <div class="info-box">
      <h4>适用范围与来源</h4>
      <p style="margin-bottom:7px;">${s.scope}</p>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${s.code.map(c => `<span class="code-ref">${c}</span>`).join('')}
      </div>
    </div>
    <div class="info-box danger">
      <h4>复用效果与局限</h4>
      <ul>${s.flaws.map(f => `<li>${f}</li>`).join('')}</ul>
    </div>
  `;
}

initSchemeGroup(document.querySelector('[data-scheme-group]'));
