const SCHEMES = [
  {
    id: 'vllm_v1',
    group: 'engine',
    short: 'vLLM v1 统一块池',
    dot: '#2563eb',
    badge: '共享块池 · 全局 LRU',
    badgeClass: 'full',
    title: 'vLLM v1 · Full 和 SWA 共用一个块池和一条 LRU 队列',
    phys: 'Full 和 SWA 向同一个块池申请、归还整块。块内因对齐空出的字节，要等整块归还后才能重新分配。',
    physDiagram: `
      <figure class="shared-pool-diagram">
        <figcaption>两类缓存如何共用一个显存池？</figcaption>
        <div class="pool-requests">
          <button type="button" data-pool-request="Full">Full 申请一块</button>
          <button type="button" data-pool-request="SWA">SWA 申请一块</button>
        </div>
        <div class="pool-join" aria-hidden="true"></div>
        <div class="pool-frame">
          <div class="pool-heading"><strong>共享块池 · BlockPool</strong><span>示例 · 每块 8 KiB</span></div>
          <div class="pool-row"><b>块 1</b><div class="pool-block" data-owner="Full">${poolBlockContents('Full')}</div></div>
          <div class="pool-row"><b>块 2</b><div class="pool-block" data-owner="SWA">${poolBlockContents('SWA')}</div></div>
          <div class="pool-row"><b>块 3</b><div class="pool-block" data-owner="free" data-allocatable aria-live="polite" aria-atomic="true">${poolBlockContents('free')}</div></div>
        </div>
        <div class="pool-footer">
          <span><i class="pool-hatch" aria-hidden="true"></i>块内碎片</span>
          <button type="button" data-pool-release disabled>归还块 3</button>
        </div>
      </figure>`,
    logic: '两类普通缓存块按 LRU 混排，闲置最久的块先回收。',
    scope: 'LRU 队列示例只画已缓存、当前没有请求占用的普通块。',
    code: ['block_pool.py · get_new_blocks'],
    flaws: [
      '前缀所需的 SWA 块被覆盖后，即使 Full KV 还在，也要回退重算。'
    ],
    drawDiagram: () => {
      // Both rows show the same queue, before and after one allocation.
      const queue = [
        { id: 'A', type: 'Full' }, { id: 'B', type: 'SWA' },
        { id: 'C', type: 'Full' }, { id: 'D', type: 'SWA' }
      ];
      const blocks = items => items.map(block => `
        <li class="lru-block" data-attention="${block.type}">
          <span>${block.type}</span><strong>块 ${block.id}</strong>
        </li>`).join('');
      return `
        <figure class="lru-example">
          <figcaption>新请求要一个 SWA 块，会取哪一块？</figcaption>
          <p>四个缓存块都已空闲。蓝色存着全局注意力（Full）的 KV，绿色存着滑窗注意力（SWA）的 KV。</p>
          <div class="lru-snapshot">
            <div class="lru-caption"><strong>分配前</strong><span>队首先取 → 队尾后取</span></div>
            <ol class="lru-queue" aria-label="分配前，从队首到队尾">${blocks(queue)}</ol>
          </div>
          <p class="lru-allocation"><strong>↓ 取队首 A</strong>新请求把 A 用作 SWA 块，A 原来的 Full KV 失效。</p>
          <div class="lru-snapshot">
            <div class="lru-caption"><strong>分配后</strong><span>B 成为新队首</span></div>
            <ol class="lru-queue" aria-label="分配后，从队首到队尾">${blocks(queue.slice(1))}</ol>
          </div>
        </figure>`;
    }
  },
  {
    id: 'sglang_static',
    group: 'engine',
    short: 'SGLang 静态分池',
    dot: '#64748b',
    badge: '启动时定容量',
    badgeClass: '',
    title: 'SGLang 静态分池 · Full 和 SWA 各用自己的显存',
    phys: '两池各自预留显存，空页只能在本池使用。两池每页的 token 数相同，每页占多少字节取决于各自的层数和 KV 形状。',
    logic: 'Full 缺页时按 LRU 淘汰可回收的叶子。SWA 缺页时按自己的 LRU 选节点。内部节点可只释放 SWA，整叶淘汰会归还叶子上仍有的两类缓存。',
    scope: '本站 Gemma-4 实测（BF16，TP=2）每页 1 个 token。按单卡各池的所有层合计，Full 每页占 10 KiB，SWA 每页占 100 KiB。',
    code: ['allocator/swa.py · SWATokenToKVPoolAllocator'],
    flaws: [
      '容量配比会影响复用。Gemma-4 实测中，调低 SWA 预留比例后，首 token 延迟 P90 从 192 秒降到 35 秒。'
    ],
    drawDiagram: () => `
      <figure class="static-pools">
        <figcaption>哪个池缺页，就从哪个池的 LRU 端淘汰</figcaption>
        <p class="static-demand">只画可淘汰的前缀节点。左边最近用过，右端标记 LRU 的节点最久没用。</p>
        <div class="static-banks">
          ${['Full', 'SWA'].map(name => `
            <section class="static-bank" data-bank="${name.toLowerCase()}" aria-label="${name} 专用池">
              <div class="static-bank-header"><h4>${name} 池</h4><span data-free-pages></span></div>
              <ol class="static-queue" aria-label="${name} 池从最近使用到最久未用的候选节点"></ol>
            </section>`).join('')}
        </div>
        <div class="static-pool-action">
          <p aria-live="polite" data-static-result></p>
          <button type="button" data-static-step></button>
        </div>
      </figure>`
  },
  {
    id: 'jenga',
    group: 'papers',
    short: 'Jenga',
    dot: '#d97706',
    badge: '整块跨类型 LRU',
    badgeClass: 'tomb',
    title: 'Jenga · 新请求需要 Full 时，按什么顺序找空间？',
    phys: '每块显存容量相同，一次只装一种 KV。块内按该类型的尺寸分格，整块清空后可以换给另一种类型。',
    logic: '整块回收时，把可回收的 Full 块和 SWA 块一起比较。每块看其中最近用过的一格，整体最久没用的先回收。退到只回收一格时，只在请求所需的类型里选。',
    scope: '图中的格数和访问时间用于举例。论文把外框叫作「大页」，把里面的一格叫作「小页」。',
    code: ['<a href="https://arxiv.org/html/2503.18292v1#S4.SS1">显存分配 · §4.1</a>', '<a href="https://arxiv.org/html/2503.18292v1#S5.SS1">访问顺序 · §5.1</a>', '<a href="https://arxiv.org/html/2503.18292v1#S5.SS4">淘汰顺序 · §5.4</a>'],
    flaws: ['Full A 被回收后，SWA A 可以继续留在显存里。后续请求要复用这段完整前缀，仍需同时满足 Full 和 SWA 的命中条件。'],
    drawDiagram: () => `
      <figure class="lru-example paper-map jenga-search" id="jenga-priority">
        <figcaption>申请一个 Full 格，从第 1 步开始</figcaption>
        <p>有就向右，拿到空间即停。没有才沿箭头往下找。</p>
        <ol class="jenga-flow" aria-label="申请一个 Full 格的五步优先级">
          ${[
            ['本请求有空 Full 格？', '直接用这一格。'],
            ['有整块空闲显存？', '切成 Full 格，取一格。'],
            ['有整块可淘汰？<small>每格都有缓存，且都没有请求占用</small>', 'Full 块和 SWA 块一起比 LRU，清空最久没用的整块，再分给 Full。'],
            ['能借到空 Full 格？', '用其他请求关联的空 Full 格。'],
            ['有可淘汰的 Full 格？', '只在 Full 格里比 LRU，回收最久没用的一格。']
          ].map(([question, action], i) => `
            <li>
              <div class="jenga-test"><b aria-hidden="true">${i + 1}</b><strong>${question}</strong></div>
              <span class="jenga-yes">有 →</span>
              <div class="jenga-result">${action}</div>
              ${i < 4 ? '<span class="jenga-miss">↓ 没有</span>' : '<span class="jenga-end">↓ 也没有：本次找不到可用空间。</span>'}
            </li>`).join('')}
        </ol>
      </figure>`,
    detail: `
      <figure class="lru-example paper-map jenga-eviction" id="jenga-eviction">
        <figcaption>第 3 步和第 5 步都可能选中 Full，但释放范围不同</figcaption>
        <p>下面是两次独立的分配。Full A 和 SWA A 对应同一个 token 位置，分别在两个块里。</p>
        <div class="jenga-cases">
          <div class="paper-step">
            <h4>第 3 步找到整块 → 到这里就停</h4>
            <p>假设这两块里的每格都有缓存，且都没有请求占用。看每块里最近用过的一格。</p>
            <div class="jenga-page">
              <span class="paper-block" data-kind="full"><b>Full A</b><small>5 分钟前</small></span>
              <span class="paper-block" data-kind="full"><b>Full B</b><small>4 分钟前</small></span>
            </div>
            <div class="jenga-page">
              <span class="paper-block" data-kind="swa"><b>SWA A</b><small>5 分钟前</small></span>
              <span class="paper-block" data-kind="swa"><b>SWA C</b><small>1 分钟前</small></span>
              <span class="paper-block" data-kind="swa"><b>SWA D</b><small>3 分钟前</small></span>
            </div>
            <p>Full 整块已有 4 分钟没用，SWA 在 1 分钟前还用过 C，先回收 Full 块。</p>
            <div class="jenga-page">
              <span class="paper-block" data-kind="released"><b>Full A</b><small>释放</small></span>
              <span class="paper-block" data-kind="released"><b>Full B</b><small>同块释放</small></span>
            </div>
            <div class="paper-block" data-kind="kept"><b>SWA A · 本次保留</b><small>它在另一块显存里</small></div>
          </div>
          <div class="paper-step">
            <h4>第 3 步没有整块，第 4 步也借不到 → 才到第 5 步</h4>
            <p>假设只有下面两块。Full B 和 SWA C 都在使用，两块都不能整块回收。</p>
            <div class="jenga-page">
              <span class="paper-block" data-kind="full"><b>Full A</b><small>可回收</small></span>
              <span class="paper-block" data-kind="full"><b>Full B</b><small>正在用</small></span>
            </div>
            <div class="jenga-page">
              <span class="paper-block" data-kind="swa"><b>SWA A</b><small>可回收</small></span>
              <span class="paper-block" data-kind="swa"><b>SWA C</b><small>正在用</small></span>
              <span class="paper-block" data-kind="swa"><b>SWA D</b><small>可回收</small></span>
            </div>
            <p>也没有空 Full 格可借。第 5 步只比较 Full，这里只有 A 可回收。</p>
            <div class="jenga-page">
              <span class="paper-block" data-kind="released"><b>Full A</b><small>释放</small></span>
              <span class="paper-block" data-kind="full"><b>Full B</b><small>仍在用</small></span>
            </div>
            <div class="paper-block" data-kind="kept"><b>SWA A · 本次保留</b><small>这次只从 Full 格中选</small></div>
          </div>
        </div>
        <p>同一位置在两层都被访问时，Jenga 会对齐访问时间。两份 KV 可能先后被选中，但淘汰 Full A 不会自动删除 SWA A。</p>
        <p>Full 会更新当前请求所有已用位置的访问时间，SWA 只更新窗口内的位置。访问时间相同的 token 格，前缀位置靠后的优先淘汰。</p>
      </figure>`
  },
  {
    id: 'sglang_unified_lru',
    group: 'engine',
    short: 'SGLang 动态池 + LRU',
    dot: '#dc2626',
    badge: '共享显存 · 分类 LRU',
    badgeClass: 'swa',
    title: 'SGLang 动态共享池 · Full 和 SWA 共享显存，各自按 LRU 淘汰',
    phys: '两侧优先利用各自带内可用的空位，也可以向中间的空闲显存扩展。若空洞在带内，分配器可在条件允许时搬动活页，让另一侧用上腾出的空间。',
    logic: '先查单独申请也放不下的类型，按该类的 LRU 回收。若两类单独都放得下、合起来却放不下，本配置先查 Full，再查 SWA。每回收一个候选就重查整笔需求，够用即停。',
    scope: 'Gemma-4 实测使用 BF16、TP=2，每页 1 个 token，每张 GPU 的共享池为 36.46 GiB。动画用其中 450 KiB 举例，S1 位于可立即回收的边界。',
    code: [
      '<a href="https://github.com/sgl-project/sglang/blob/3d4f0658d19e0db14c20b03f120ba74be814f361/python/sglang/srt/arg_groups/fields/memory.py#L25-L96">启动参数定义</a>',
      '<a href="https://github.com/sgl-project/sglang/blob/3d4f0658d19e0db14c20b03f120ba74be814f361/python/sglang/srt/mem_cache/kv/memory/arena.py#L90-L105">共享显存布局</a>',
      '<a href="https://github.com/sgl-project/sglang/blob/3d4f0658d19e0db14c20b03f120ba74be814f361/python/sglang/srt/mem_cache/unified_radix_cache.py#L1002-L1046">回收顺序</a>'
    ],
    flaws: ['Full 淘汰整叶时会一并释放叶上仍驻留的窗口。反过来，SWA 可只释放内部节点的窗口。本次实测中，一个节点释放了 274 个 token 的窗口缓存，Full 仍占显存。'],
    drawDiagram: () => `
      <div class="dynamic-pool-demo">
        <div class="arena-settings">
          <h4>启动参数</h4>
          <dl>
            <div><dt><code>--enable-unified-memory</code></dt><dd>开启动态池，Full 和 SWA 从同一片显存按需取页。</dd></div>
            <div><dt><code>--radix-eviction-policy lru</code></dt><dd>使用普通 LRU。先选回收类型，再从该类选最久未用的候选。</dd></div>
          </dl>
        </div>
        <figure class="arena-physical">
          <figcaption>物理共享 · 两侧怎样分配显存？</figcaption>
          <p>SWA 每页 100 KiB，Full 每页 10 KiB。中间的斜纹是两侧都能申请的空闲显存。</p>
          <div class="arena-addresses"><strong>SWA 向右扩展 →</strong><strong>← Full 向左扩展</strong></div>
          <div class="arena-map" role="img">
            <div class="arena-strip" aria-hidden="true">
              <div class="arena-swa-page"><b>S2</b></div>
              <div class="arena-swa-page" data-edge-page><b data-edge-name>S1</b></div>
              <div class="arena-gap">空闲</div>
              <div class="arena-full-pages"></div>
            </div>
          </div>
          <div class="arena-counts" aria-hidden="true">
            <span>SWA <b data-swa-count></b></span><strong data-free-count></strong><span>Full <b data-full-count></b></span>
          </div>
        </figure>
        <figure class="arena-eviction">
          <figcaption>逻辑淘汰 · 缺页时先回收谁？</figcaption>
          <p>每行只给本类的可淘汰节点排序。轮到 SWA 就取 SWA 行的最右端，即使 Full 行的 F1 更久没用也会保留。</p>
          <div class="static-banks">
            ${['Full', 'SWA'].map(name => `
              <div class="static-bank" data-bank="${name.toLowerCase()}">
                <div class="static-bank-header"><h4>${name}</h4><span>${name === 'Full' ? '叶节点' : '窗口'}</span></div>
                <ol class="static-queue" aria-label="${name} 淘汰候选"></ol>
              </div>`).join('')}
          </div>
          <div class="arena-playback">
            <p data-arena-result aria-live="polite" aria-atomic="true"></p>
            <button type="button" data-arena-step></button>
          </div>
        </figure>
      </div>`
  },
  {
    id: 'sglang_ideal',
    group: 'engine',
    short: 'SGLang 理想场景',
    dot: '#0284c7',
    file: 'sglang-ideal.html'
  },
  {
    id: 'sglang_state_cost',
    group: 'papers',
    short: 'FlashStates 检查点',
    dot: '#7c3aed',
    badge: '注意力 KV + 递推快照',
    badgeClass: 'linear',
    title: 'FlashStates · 下一轮怎样从第 1001 个 token 接着算？',
    phys: '注意力层逐个 token 保存 KV。递推层每读一个 token 就更新自己的状态，轮次结束时可以单独存一份快照，即使最后一个 KV 页只写了一部分。',
    logic: '显存紧张时，比较淘汰后重算要花的时间和实际能腾出的显存。近期使用情况相近时，腾出同样多的显存，优先淘汰重算更便宜的恢复点。',
    scope: '论文面向注意力与递推层混合的模型，如注意力搭配线性注意力或 Mamba。SGLang 的 state_cost 只调整递推快照的淘汰顺序，Full KV 仍按 LRU 回收。',
    code: ['<a href="https://github.com/FutureMLS-Lab/FlashStates/blob/e3ff1fdb46e560ef1b1755662727ae2f1e83b23a/docs/FlashStates_Release.pdf">FlashStates 论文 §3–4</a>', '<a href="https://github.com/sgl-project/sglang/blob/3d4f0658d19e0db14c20b03f120ba74be814f361/python/sglang/srt/mem_cache/unified_cache/components/mamba.py#L682-L759">SGLang 检查点评分</a>'],
    flaws: ['假如 A 只留下第 960 个 token 的快照及所需 KV，下次就要重算 961–1000 这 40 个旧 token，才能处理新输入。'],
    drawDiagram: () => `
      <figure class="lru-example paper-map">
        <figcaption>A 在第 1000 个 token 结束时，快照存在哪？</figcaption>
        <p>假设每页能放 64 个 token 的 KV。前 960 个刚好写满 15 页，下面放大 A 的第 16 页。</p>
        <div class="flash-tail">
          <div class="flash-page">
            <div class="flash-written"><b>961–1000</b><small>已写 40 格 KV</small></div>
            <div class="flash-empty"><b>1001–1024</b><small>空余 24 格</small></div>
          </div>
          <div class="paper-block flash-checkpoint"><strong>A 的递推快照</strong><small>读完第 1000 个时单独保存</small></div>
        </div>
        <p>下一轮沿用 A 的前 1000 个 token，再追加 20 个。用这份快照和前 1000 个的 KV，就只需计算新增的 20 个。</p>
      </figure>
      <figure class="lru-example paper-map">
        <figcaption>淘汰 A 的恢复点，哪些 KV 跟着释放？</figcaption>
        <p>A 和 B 的前 960 个 token 相同，从 961 起内容不同，各写自己的尾页。假设这次选中 A，B 继续保留。</p>
        <div class="flash-fork">
          <div class="paper-block flash-shared" data-kind="full"><strong>共享 KV · 保留</strong><span>1–960 · 共 15 页</span><small>B 仍在用</small></div>
          <div class="flash-branches">
            <div class="flash-branch">
              <div class="paper-block" data-kind="released"><strong>A 的尾页</strong><span>整页释放</span><small>页内写了 40 格 KV</small></div>
              <div class="paper-block" data-kind="released"><strong>A 的快照</strong><span>释放</span><small>第 1000 个 token</small></div>
            </div>
            <div class="flash-branch">
              <div class="paper-block" data-kind="kept"><strong>B 的尾页</strong><span>保留</span><small>B 的 961–1024</small></div>
              <div class="paper-block" data-kind="kept"><strong>B 的快照</strong><span>保留</span><small>第 1024 个 token</small></div>
            </div>
          </div>
        </div>
      </figure>`
  },
  {
    id: 'sglang_joint_lru',
    group: 'engine',
    short: 'SGLang Joint LRU',
    dot: '#0d9488',
    badge: '共享显存',
    badgeClass: 'swa',
    title: 'SGLang Joint LRU · Full 和 SWA 一起排，最久没用的先回收',
    phys: '和动态池 + LRU 一样，Full 和 SWA 共用一片显存。显存可以整理时，一侧释放的空间也能给另一侧用。',
    logic: 'SGLang 普通 LRU 先选类型。Joint LRU 把 Full 分支末端和 SWA 窗口一起排，最久没用的先回收。若选中 SWA，只释放窗口。空间够用即停。',
    scope: '开启前缀缓存且动态池能整理显存时生效。模型须只有一种 SWA 窗口，且无 Mamba 等状态缓存。',
    code: ['--radix-eviction-policy joint_lru', '<a href="https://github.com/sgl-project/sglang/blob/3d4f0658d19e0db14c20b03f120ba74be814f361/python/sglang/srt/mem_cache/unified_radix_cache.py#L1541-L1585">SGLang 淘汰实现</a>', '<a href="https://github.com/vllm-project/vllm/blob/130bbe3e4d1c9fc0b8c9df8e62b9dfd679c28088/vllm/v1/core/block_pool.py#L673-L708">vLLM 块池取块</a>'],
    flaws: ['如果被回收的 SWA 窗口正好在分叉处，新请求即使找到 Full KV，也可能要回退重算。<a href="sglang-ideal.html#fork-case">看分叉示例</a>'],
    drawDiagram: () => `
      <figure class="lru-example joint-lru-map">
        <figcaption>选中 Full 或 SWA，前缀 A 会留下什么？</figcaption>
        <p>两种引擎都把可回收的普通 Full 和 SWA 缓存一起排，最久没用的在左。下面两种情况都从 A 的两类缓存齐全时开始，各看一次回收。</p>
        <h3 class="joint-case-title">先选中 Full A</h3>
        <ol class="lru-queue joint-queue" aria-label="Full A 排在队首时的候选顺序">
          <li class="lru-block"><strong>Full A</strong><span>本次选中</span></li>
          <li class="lru-block" data-attention="SWA"><strong>SWA B</strong></li>
          <li class="lru-block" data-attention="SWA"><strong>SWA A</strong></li>
        </ol>
        <div class="joint-branch" aria-hidden="true"></div>
        <div class="joint-comparison">
          <section class="joint-engine" aria-labelledby="joint-vllm">
            <h4 id="joint-vllm">vLLM v1<small>回收选中的块</small></h4>
            <div class="joint-cache"><strong>Full A</strong><span>释放</span></div>
            <div class="joint-cache kept"><strong>SWA A</strong><span>本次保留</span></div>
          </section>
          <section class="joint-engine" aria-labelledby="joint-sglang">
            <h4 id="joint-sglang">SGLang Joint LRU<small>回收整个分支末端</small></h4>
            <div class="joint-cache"><strong>Full A</strong><span>释放</span></div>
            <div class="joint-cache"><strong>SWA A</strong><span>随末端一起释放</span></div>
          </section>
        </div>
        <h3 class="joint-case-title">先选中 SWA A</h3>
        <ol class="lru-queue joint-queue" aria-label="SWA A 排在队首时的候选顺序">
          <li class="lru-block" data-attention="SWA"><strong>SWA A</strong><span>本次选中</span></li>
          <li class="lru-block"><strong>Full B</strong></li>
          <li class="lru-block"><strong>Full A</strong></li>
        </ol>
        <div class="joint-branch" aria-hidden="true"></div>
        <div class="joint-comparison">
          <section class="joint-engine" aria-labelledby="joint-vllm-swa">
            <h4 id="joint-vllm-swa">vLLM v1<small>回收选中的 SWA 块</small></h4>
            <div class="joint-cache kept"><strong>Full A</strong><span>本次保留</span></div>
            <div class="joint-cache"><strong>SWA A</strong><span>释放</span></div>
          </section>
          <section class="joint-engine" aria-labelledby="joint-sglang-swa">
            <h4 id="joint-sglang-swa">SGLang Joint LRU<small>只回收节点上的窗口</small></h4>
            <div class="joint-cache kept"><strong>Full A</strong><span>本次保留</span></div>
            <div class="joint-cache"><strong>SWA A</strong><span>释放</span></div>
          </section>
        </div>
      </figure>`
  },
  {
    id: 'deepseek_v41',
    group: 'papers',
    short: 'DeepSeek V4.1 特化',
    dot: '#059669',
    badge: '编码器短窗重放',
    badgeClass: 'good',
    title: 'DeepSeek V4.1 · 复用前缀，为新请求重建 SWA 窗口',
    phys: '主 KV 和索引键放在共享前缀缓存里。每个请求槽另有自己的环形缓冲区，保存当前请求最近的 SWA 数据。',
    logic: '生成向前推进时，新位置循环使用旧窗口槽位。新请求命中前缀后，重算末尾最多 128 个 token，把自己的窗口补齐。',
    scope: '图中采用 SGLang 的 DeepSeek V4.1 编码器重放模式。所引版本中这是实验选项，需要显式开启。',
    code: ['--enable-encoder-swa-bounded-replay', '<a href="https://github.com/sgl-project/sglang/blob/3d4f0658d19e0db14c20b03f120ba74be814f361/python/sglang/srt/arg_groups/fields/exec_.py#L215-L219">开关与缓存范围</a>', '<a href="https://github.com/sgl-project/sglang/blob/3d4f0658d19e0db14c20b03f120ba74be814f361/python/sglang/srt/model_executor/encoder_swa_replay.py#L21-L42">尾部重放规则</a>'],
    flaws: ['省下为历史前缀常驻 SWA 窗口的显存。代价是新请求即使命中长前缀，也需要计算一段已见过的输入。'],
    drawDiagram: () => `
      <figure class="lru-example paper-map">
        <figcaption>新请求 B 命中 1,024 个 token，哪段需要重算？</figcaption>
        <div class="paper-step">
          <h4>前缀可以共享，每个请求另有自己的短窗</h4>
          <div class="paper-pair">
            <div class="paper-block" data-kind="full"><strong>共享前缀</strong><span>主 KV 和索引键</span></div>
            <div class="paper-block" data-kind="swa"><strong>B 的编码器 SWA 窗口</strong><span>待填最近 128 个 token</span></div>
          </div>
        </div>
        <div class="paper-step">
          <h4>B 接着计算的位置</h4>
          <div class="paper-replay">
            <div class="paper-block" data-kind="full"><strong>1–896</strong><span>直接复用</span></div>
            <span class="paper-arrow" aria-hidden="true">→</span>
            <div class="paper-block" data-kind="swa"><strong>897–1,024</strong><span>重算并填好窗口</span></div>
            <span class="paper-arrow" aria-hidden="true">→</span>
            <div class="paper-block"><strong>1,025 起</strong><span>处理新输入</span></div>
          </div>
        </div>
      </figure>`
  }
];

function poolBlockContents(owner) {
  if (owner === 'free') return '<span>空闲 · Full 或 SWA 均可申请</span>';
  if (owner === 'Full') return '<span>Full KV · 8 KiB</span>';
  return '<span>SWA KV · 6 KiB</span><span class="pool-hatch" aria-label="2 KiB 块内碎片">2 KiB</span>';
}

function initSharedPool(figure) {
  const block = figure.querySelector('[data-allocatable]');
  const requests = figure.querySelectorAll('[data-pool-request]');
  const release = figure.querySelector('[data-pool-release]');
  function assign(owner) {
    block.dataset.owner = owner;
    block.innerHTML = poolBlockContents(owner);
    const allocated = owner !== 'free';
    requests.forEach(button => { button.disabled = allocated; });
    release.disabled = !allocated;
  }
  requests.forEach(button => button.addEventListener('click', () => assign(button.dataset.poolRequest)));
  release.addEventListener('click', () => assign('free'));
}

function initStaticPools(figure) {
  // F1 and F2 have already released their SWA pages. S1 is an internal node.
  const full = ['F6', 'F5', 'F4', 'F3', 'F2', 'F1'];
  const swa = ['S6', 'S5', 'S4', 'S3', 'S2', 'S1'];
  const states = [
    {
      full, swa, swaFree: 1,
      result: '请求 A 要从两池各取 1 页。Full 已满，SWA 还有 1 页空闲。',
      action: '运行请求 A'
    },
    {
      full: ['A', ...full.slice(0, -1)], swa: ['A', ...swa], swaFree: 0,
      result: 'Full 淘汰 F1，SWA 用空闲页，保留 S1。请求 A 结束后，A 排在两边的最左端。',
      action: '运行请求 B'
    },
    {
      full: ['B', 'A', ...full.slice(0, -2)], swa: ['B', 'A', ...swa.slice(0, -1)], swaFree: 0,
      result: '请求 B 也各需 1 页。两池都满，Full 淘汰 F2，SWA 淘汰 S1 的滑窗缓存。B 用完后排到左端。',
      action: '还原示例'
    }
  ];
  const button = figure.querySelector('[data-static-step]');
  let index = 0;
  function render() {
    const state = states[index];
    for (const bank of figure.querySelectorAll('[data-bank]')) {
      const kind = bank.dataset.bank;
      const free = kind === 'full' ? 0 : state.swaFree;
      bank.querySelector('[data-free-pages]').textContent = free ? '空闲 1 页' : '已满';
      const nodes = state[kind];
      bank.querySelector('ol').innerHTML = nodes.map((id, i) => {
        const tail = i === nodes.length - 1;
        const entering = i === 0 && index > 0;
        return `<li class="static-slot${entering ? ' is-new' : ''}"><b>${id}</b>${tail ? '<span class="static-lru">LRU</span>' : ''}</li>`;
      }).join('');
    }
    figure.querySelector('[data-static-result]').textContent = state.result;
    button.textContent = state.action;
  }
  button.addEventListener('click', () => {
    index = (index + 1) % states.length;
    render();
  });
  render();
}

function initDynamicPool(demo) {
  const capacity = 450; // KiB in the illustrated address range.
  const swaPageSize = 100;
  const fullPageSize = 10;
  const frames = [
    {
      edge: 'S1', fullPages: 10,
      message: 'Full 接下来要 6 页，共 60 KiB。现有的 150 KiB 空闲够用，两行都无需淘汰。',
      action: '给 Full 分配 6 页'
    },
    {
      edge: 'S1', fullPages: 16, victim: 'S1',
      message: '还剩 90 KiB。新请求各要 1 页：Full 的 10 KiB 放得下，SWA 的 100 KiB 放不下，先淘汰 SWA 的 S1。',
      action: '淘汰 S1 的窗口'
    },
    {
      edge: null, fullPages: 16,
      message: 'S1 的窗口已回收，S2 成为 SWA 的 LRU。上图的边界退回 1 页，空闲增到 190 KiB，Full 候选都保留。',
      action: '给新请求各分配 1 页'
    },
    {
      edge: '新页', fullPages: 17,
      message: '两侧各取 1 页，空闲还剩 80 KiB。新页正被请求使用，两行候选都保持原序。',
      action: '重新演示'
    }
  ];
  const map = demo.querySelector('.arena-map');
  const edgePage = demo.querySelector('[data-edge-page]');
  const button = demo.querySelector('[data-arena-step]');
  const fullCandidates = ['F6', 'F5', 'F4', 'F3', 'F2', 'F1'];
  const banks = demo.querySelectorAll('[data-bank]');
  map.style.setProperty('--swa-page', `${100 * swaPageSize / capacity}%`);
  map.style.setProperty('--full-page', `${100 * fullPageSize / capacity}cqw`);
  let index = 0;
  function render() {
    const frame = frames[index];
    const swaPages = frame.edge ? 2 : 1;
    const swaUsed = swaPages * swaPageSize;
    const fullUsed = frame.fullPages * fullPageSize;
    const free = capacity - swaUsed - fullUsed;
    map.style.setProperty('--swa-used', `${100 * swaUsed / capacity}%`);
    map.style.setProperty('--full-used', `${100 * fullUsed / capacity}%`);
    edgePage.classList.toggle('is-free', !frame.edge);
    demo.querySelector('[data-edge-name]').textContent = frame.edge || '';
    demo.querySelector('[data-swa-count]').textContent = `${swaPages} 页`;
    demo.querySelector('[data-free-count]').textContent = `空闲 ${free} KiB`;
    demo.querySelector('[data-full-count]').textContent = `${frame.fullPages} 页`;
    map.setAttribute('aria-label', `从低地址到高地址：SWA ${swaPages} 页，空闲 ${free} KiB，Full ${frame.fullPages} 页。`);
    const swaCandidates = frame.edge === 'S1' ? ['S2', 'S1'] : ['S2'];
    banks.forEach(bank => {
      const candidates = bank.dataset.bank === 'full' ? fullCandidates : swaCandidates;
      bank.querySelector('ol').innerHTML = candidates.map((id, i) => {
        const tail = i === candidates.length - 1;
        const victim = id === frame.victim ? ' is-victim' : '';
        return `<li class="static-slot${victim}"><b>${id}</b>${tail ? '<span class="static-lru">LRU</span>' : ''}</li>`;
      }).join('');
    });
    demo.querySelector('[data-arena-result]').textContent = frame.message;
    button.textContent = frame.action;
  }
  button.addEventListener('click', () => {
    index = (index + 1) % frames.length;
    render();
  });
  render();
}

function schemeControl(scheme, panelId) {
  const label = `<span class="tab-dot" style="background:${scheme.dot}"></span>${scheme.short}`;
  if (panelId && !scheme.file) {
    return `<button class="tab-btn" data-scheme="${scheme.id}" type="button" aria-controls="${panelId}">${label}</button>`;
  }
  const href = scheme.file || `engine-schemes.html?scheme=${scheme.id}`;
  const current = !panelId && scheme.file && new URL(href, location.href).pathname === location.pathname;
  return `<a class="tab-btn${current ? ' active' : ''}" href="${href}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
}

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
      </div>
      <div class="card card-pad info-stack"></div>
      <div class="scheme-detail" hidden></div>
    </div>
  `);
  const controls = group.querySelector('.tab-strip');
  controls.setAttribute('aria-labelledby', group.getAttribute('aria-labelledby'));
  const panel = group.querySelector('.arch-layout');
  panel.id = group.id + '-panel';
  controls.innerHTML = schemes.map(s => schemeControl(s, panel.id)).join('');

  const panelSchemes = schemes.filter(s => !s.file);
  const buttons = controls.querySelectorAll('button');
  function selectScheme(scheme) {
    buttons.forEach(button => {
      const selected = button.dataset.scheme === scheme.id;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    renderSchemePanel(panel, scheme);
  }
  const url = new URL(window.location.href);
  buttons.forEach((button, i) => button.addEventListener('click', () => {
    const scheme = panelSchemes[i];
    selectScheme(scheme);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      url.searchParams.set('scheme', scheme.id);
      window.history.replaceState(null, '', url);
    } else if (url.protocol === 'file:') {
      url.hash = 'scheme=' + scheme.id;
      window.history.replaceState(null, '', url);
    }
  }));
  const fileSelection = url.protocol === 'file:' && new URLSearchParams(url.hash.slice(1)).get('scheme');
  const requested = panelSchemes.find(s => s.id === (fileSelection || url.searchParams.get('scheme')));
  selectScheme(requested || panelSchemes.find(s => s.id === group.dataset.initialScheme) || panelSchemes[0]);
}

function renderSchemePanel(panel, s) {
  panel.dataset.activeScheme = s.id;
  panel.querySelector('.scheme-title').textContent = s.title;
  const badge = panel.querySelector('.pill');
  badge.textContent = s.badge;
  badge.className = 'pill ' + s.badgeClass;
  panel.querySelector('.scheme-diagram').innerHTML = (s.physDiagram || '') + s.drawDiagram();

  panel.querySelector('.info-stack').innerHTML = `
    <div class="info-box">
      <h4>物理显存机制</h4>
      <p>${s.phys}</p>
    </div>
    <div class="info-box">
      <h4>${s.group === 'papers' ? '缓存回收与复用' : '逻辑淘汰策略'}</h4>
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
  const detail = panel.querySelector('.scheme-detail');
  detail.innerHTML = s.detail || '';
  detail.hidden = !s.detail;
  const sharedPool = panel.querySelector('.shared-pool-diagram');
  if (sharedPool) initSharedPool(sharedPool);
  const staticPools = panel.querySelector('.static-pools');
  if (staticPools) initStaticPools(staticPools);
  const dynamicPool = panel.querySelector('.dynamic-pool-demo');
  if (dynamicPool) initDynamicPool(dynamicPool);
}

const schemeGroup = document.querySelector('[data-scheme-group]');
if (schemeGroup) initSchemeGroup(schemeGroup);

const engineSubnav = document.querySelector('[data-engine-subnav]');
if (engineSubnav) {
  engineSubnav.innerHTML = SCHEMES.filter(s => s.group === 'engine').map(s => schemeControl(s)).join('');
}
