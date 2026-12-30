/* ============================================================
 * 文件作用：lotus-stem 的全部前端交互（原生 JS，零框架、零 jQuery）：
 *           1) 暗色三态切换（system → light → dark）+ 跟随系统
 *           2) 代码块右上角语言标签（优先读建站时写入的 data-language-label）
 *           3) 代码块 .gutter 行号列宽按最大行号位数收紧
 *           4) 独占段落的带 alt 图片包成 figure + figcaption
 *           5) 页脚第一行古诗词（请求今日诗词接口，失败时保持空白）
 *           6) 文章目录（按正文 h2/h3 生成右侧固定目录与窄屏折叠目录，滚动高亮当前标题）
 * 日常改这里：切换顺序/文案改 MODES、MODE_LABELS；选择器与类名在文末六个函数里集中维护；
 *           诗词接口地址与拼接格式改 initFooterPoem；目录收录层级改 initPostToc 里的选择器。
 * 勿动区域：localStorage 键名 'theme' 与取值 system/light/dark 必须和 _partial/head.ejs
 *           内联防闪烁脚本一致；语言标签、行号列宽、图注、页脚诗词、目录容器的 DOM 钩子已由 CSS/EJS 对应。
 * ============================================================ */
(function () {
  'use strict';

  var THEME_KEY = 'theme';
  var MODES = ['system', 'light', 'dark'];
  var MODE_LABELS = {
    system: '跟随系统',
    light: '浅色',
    dark: '暗色'
  };

  var root = document.documentElement;
  var mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  /* ---------- 1. 暗色切换：读写状态 ---------- */

  function readMode() {
    var saved = null;
    try {
      saved = window.localStorage.getItem(THEME_KEY);
    } catch (error) {
      saved = null;
    }
    return MODES.indexOf(saved) !== -1 ? saved : 'system';
  }

  function saveMode(mode) {
    try {
      window.localStorage.setItem(THEME_KEY, mode);
    } catch (error) {
      /* 隐私模式禁用 localStorage 时仍允许本次会话切换 */
    }
  }

  function resolveTheme(mode) {
    if (mode === 'system') {
      return mediaQuery && mediaQuery.matches ? 'dark' : 'light';
    }
    return mode;
  }

  function updateThemeButton(mode) {
    var button = document.getElementById('theme-toggle');
    if (!button) return;
    var label = MODE_LABELS[mode] || MODE_LABELS.system;
    button.setAttribute('data-mode', mode);
    button.setAttribute('aria-label', '配色模式：' + label + '，点击切换');
    button.setAttribute('title', '配色模式：' + label + '（点击切换）');
  }

  /* 把解析后的明暗写到 data-theme（控制 CSS 变量），把用户所选模式写到 data-theme-mode（控制图标）。 */
  function applyTheme(mode) {
    root.setAttribute('data-theme', resolveTheme(mode));
    root.setAttribute('data-theme-mode', mode);
    updateThemeButton(mode);
  }

  function nextMode(mode) {
    var index = MODES.indexOf(mode);
    return MODES[(index + 1) % MODES.length];
  }

  function initThemeToggle() {
    var button = document.getElementById('theme-toggle');
    applyTheme(readMode());

    if (button) {
      button.addEventListener('click', function () {
        var next = nextMode(readMode());
        saveMode(next);
        applyTheme(next);
      });
    }

    /* 仅当状态为 system 时，系统主题变化才实时生效；手动 light/dark 不受影响。 */
    if (mediaQuery) {
      var handleSystemChange = function () {
        if (readMode() === 'system') applyTheme('system');
      };
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleSystemChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(handleSystemChange);
      }
    }

    /* 其他标签页改了 localStorage['theme'] 时同步当前页。 */
    window.addEventListener('storage', function (event) {
      if (event.key === THEME_KEY) applyTheme(readMode());
    });
  }

  /* ---------- 2. 代码块右上角语言标签 ---------- */

  function normalizeLanguage(value) {
    var lang = String(value || '').trim().toLowerCase();
    if (!lang || lang === 'highlight' || lang === 'hljs' || lang === 'figure') return 'text';
    lang = lang.replace(/^\{?\.?/, '').replace(/\}$/, '');
    return /^[a-z0-9_+#.-]+$/.test(lang) ? lang : 'text';
  }

  function detectLanguage(figure) {
    /* 主题 scripts/code-language.js 会在建站时写入 data-language-label；无语言围栏固定为 text。 */
    var annotated = figure.getAttribute('data-language-label');
    if (annotated) return normalizeLanguage(annotated);

    /* 兼容 Hexo 的 language_attr: true 或自定义高亮输出 */
    var dataLanguage = figure.getAttribute('data-language');
    if (dataLanguage) return normalizeLanguage(dataLanguage);

    /* 兜底：从 figure 的类名中取 language-xxx / lang-xxx / 裸语言类（Hexo 8 输出 highlight bash）。 */
    var classes = String(figure.className || '').split(/\s+/);
    for (var i = 0; i < classes.length; i++) {
      var name = classes[i];
      if (!name) continue;
      var matched = name.match(/^(?:language|lang)-(.+)$/);
      if (matched) return normalizeLanguage(matched[1]);
      if (name !== 'highlight' && /^[a-z0-9_+#.-]+$/i.test(name)) {
        return normalizeLanguage(name);
      }
    }
    return 'text';
  }

  function addLanguageLabels() {
    var figures = document.querySelectorAll('.post-content figure.highlight');
    Array.prototype.forEach.call(figures, function (figure) {
      var label = detectLanguage(figure);
      var badge = figure.querySelector(':scope > .code-language');
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'code-language';
        figure.appendChild(badge);
      }
      badge.textContent = label;
    });
  }

  /* ---------- 3. 代码块行号列宽：按最大行号位数收紧 ---------- */

  function formatCodeGutters() {
    var figures = document.querySelectorAll('.post-content figure.highlight');
    Array.prototype.forEach.call(figures, function (figure) {
      var gutter = figure.querySelector('td.gutter');
      if (!gutter) return;
      var lineNumbers = gutter.querySelectorAll('.line');
      if (!lineNumbers.length) return;

      var maxDigits = 1;
      Array.prototype.forEach.call(lineNumbers, function (line) {
        var digits = (line.textContent || '').trim().length;
        if (digits > maxDigits) maxDigits = digits;
      });

      /* 规格：位数 × ch + 0.5ch；ch 相对 .gutter 的等宽字体，不依赖具体像素字号。 */
      gutter.style.width = 'calc(' + maxDigits + 'ch + 0.5ch)';
    });
  }

  /* ---------- 4. 图注：独占一段且 alt 非空的图片 ---------- */

  function soleImageOf(node) {
    if (!node || node.nodeType !== 1) return null;
    if (node.tagName === 'IMG') return node;
    if (node.tagName !== 'A') return null;

    /* 允许 <a><img></a> 这种整段只有一个链接图片的情况，其余一律视为行内图片。 */
    var meaningful = [];
    Array.prototype.forEach.call(node.childNodes, function (child) {
      if (child.nodeType === 3) {
        if (child.nodeValue.trim()) meaningful.push(child);
      } else {
        meaningful.push(child);
      }
    });
    if (meaningful.length !== 1) return null;
    return meaningful[0].nodeType === 1 && meaningful[0].tagName === 'IMG' ? meaningful[0] : null;
  }

  function createImageFigure(node, alt) {
    var figure = document.createElement('figure');
    figure.className = 'post-figure';

    var caption = document.createElement('figcaption');
    caption.textContent = alt;

    figure.appendChild(node);
    figure.appendChild(caption);
    return figure;
  }

  function wrapCaptionedImages() {
    if (document.body.getAttribute('data-captions') !== 'true') return;

    var contents = document.querySelectorAll('.post-content');
    Array.prototype.forEach.call(contents, function (content) {
      var paragraphs = content.querySelectorAll('p');
      Array.prototype.forEach.call(paragraphs, function (paragraph) {
        /* 表格内、已有 figure 内不处理 */
        if (paragraph.closest('table') || paragraph.closest('figure')) return;

        var meaningful = [];
        Array.prototype.forEach.call(paragraph.childNodes, function (child) {
          if (child.nodeType === 3) {
            if (child.nodeValue.trim()) meaningful.push(child);
          } else if (child.nodeType === 1 && child.tagName !== 'BR') {
            meaningful.push(child);
          }
        });

        /* 独占一段：除了空白/换行外，段落里只有一个元素；含文字或其他元素则是行内图片。 */
        if (meaningful.length !== 1) return;
        var image = soleImageOf(meaningful[0]);
        if (!image || image.closest('table')) return;

        var alt = (image.getAttribute('alt') || '').trim();
        if (!alt) return;

        var figure = createImageFigure(meaningful[0], alt);
        paragraph.parentNode.insertBefore(figure, paragraph);
        paragraph.parentNode.removeChild(paragraph);
      });

      /* 兜底：原始 HTML 直接写在正文顶层的 <img>（未经 <p> 包裹）也按独占图片处理。 */
      var directChildren = Array.prototype.slice.call(content.children);
      Array.prototype.forEach.call(directChildren, function (child) {
        if (!child || child.tagName !== 'IMG' || child.closest('table') || child.closest('figure')) return;
        var alt = (child.getAttribute('alt') || '').trim();
        if (!alt) return;
        content.insertBefore(createImageFigure(child, alt), child);
      });
    });
  }

  /* ---------- 页脚古诗词：请求今日诗词接口，渲染到页脚第一行 ---------- */

  function initFooterPoem() {
    var el = document.querySelector('.site-footer__poem');
    if (!el || !window.fetch) return;
    fetch('https://v1.jinrishici.com/all.json')
      .then(function (res) {
        return res.ok ? res.json() : Promise.reject();
      })
      .then(function (data) {
        if (!data || !data.content) return;
        var author = data.author || '';
        var origin = data.origin ? '《' + data.origin + '》' : '';
        var source = author || origin ? ' —— ' + author + origin : '';
        el.textContent = '「' + data.content + '」' + source;
      })
      .catch(function () {}); // 接口不可用时留空，由 CSS 的 :empty 规则折叠，不占空行
  }

  /* ---------- 文章目录：扫描正文 h2/h3 生成侧栏与折叠目录，滚动高亮当前标题 ---------- */

  function initPostToc() {
    var content = document.querySelector('.post-content');
    var aside = document.querySelector('.post-toc');
    var inline = document.querySelector('.post-toc-inline');
    if (!content || !aside || !inline) return;

    var headings = Array.prototype.slice.call(content.querySelectorAll('h2, h3'));
    if (!headings.length) return; // 没有 h2/h3 时模板中的目录保持 hidden，不出现空盒子

    var rootList = document.createElement('ol');
    rootList.className = 'post-toc__list';
    var links = [];
    var lastH2 = null;
    var subList = null;

    headings.forEach(function (heading, index) {
      if (!heading.id) heading.id = 'toc-' + (index + 1);
      var item = document.createElement('li');
      var link = document.createElement('a');
      link.href = '#' + heading.id;
      link.textContent = heading.textContent || '';
      item.appendChild(link);
      links.push({ heading: heading, link: link });

      if (heading.tagName === 'H2') {
        rootList.appendChild(item);
        lastH2 = item;
        subList = null;
      } else if (lastH2) {
        if (!subList) {
          subList = document.createElement('ol');
          lastH2.appendChild(subList);
        }
        subList.appendChild(item);
      } else {
        rootList.appendChild(item);
      }
    });

    aside.querySelector('.post-toc__nav').appendChild(rootList);
    inline.querySelector('.post-toc-inline__nav').appendChild(rootList.cloneNode(true));
    aside.hidden = false;
    inline.hidden = false;

    // 标题 id 由脚本生成，带 hash 打开时需要手动定位一次
    if (location.hash) {
      var hashId = location.hash.slice(1);
      try {
        hashId = decodeURIComponent(hashId);
      } catch (error) {}
      var target = document.getElementById(hashId);
      if (target && content.contains(target)) target.scrollIntoView();
    }

    // 滚动高亮：取最后一个越过顶部阅读线的标题；页面滚到底时强制最后一项
    var ticking = false;
    function updateActive() {
      ticking = false;
      var active = links[0];
      var line = 64; // 阅读线：标题进入视口顶部 64px 内即算当前章节（scroll-margin-top 为 24px）
      for (var i = 0; i < links.length; i++) {
        if (links[i].heading.getBoundingClientRect().top <= line) {
          active = links[i];
        } else {
          break;
        }
      }
      var doc = document.documentElement;
      if (window.innerHeight + window.pageYOffset >= doc.scrollHeight - 2) {
        active = links[links.length - 1];
      }
      links.forEach(function (item) {
        item.link.classList.toggle('is-active', item === active);
      });
    }
    function requestActive() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateActive);
    }
    window.addEventListener('scroll', requestActive, { passive: true });
    window.addEventListener('resize', requestActive);
    updateActive();
  }

  /* ---------- 启动：DOM 就绪后依次执行 ---------- */

  function init() {
    initThemeToggle();
    addLanguageLabels();
    formatCodeGutters();
    wrapCaptionedImages();
    initFooterPoem();
    initPostToc();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
