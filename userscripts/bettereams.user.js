// ==UserScript==
// @name         BetterEAMS
// @namespace    https://github.com/henryli/bettereams
// @version      0.11.0
// @description  Improve ShanghaiTech EAMS course search, filtering, layout, favorites, schedule conflict checks, and CourseBench ratings.
// @author       BetterEAMS
// @homepageURL  https://github.com/Maotechh/BetterEAMS
// @supportURL   https://github.com/Maotechh/BetterEAMS/issues
// @updateURL    https://raw.githubusercontent.com/Maotechh/BetterEAMS/main/userscripts/bettereams.user.js
// @downloadURL  https://raw.githubusercontent.com/Maotechh/BetterEAMS/main/userscripts/bettereams.user.js
// @match        https://eams.shanghaitech.edu.cn/eams/stdElectCourse!defaultPage.action*
// @match        http://eams.shanghaitech.edu.cn/eams/stdElectCourse!defaultPage.action*
// @match        https://eams.shanghaitech.edu.cn/eams/stdElectCourse.action*
// @match        http://eams.shanghaitech.edu.cn/eams/stdElectCourse.action*
// @run-at       document-start
// @noframes
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @connect      coursebench.org
// ==/UserScript==

(function () {
  "use strict";

  const APP_ID = "better-eams";
  const APP_VERSION = "0.11.0";
  const STORAGE_KEY = `${APP_ID}:state:v1`;
  const FAVORITES_KEY = `${APP_ID}:favorites:v1`;
  const PLANS_KEY = `${APP_ID}:plans:v1`;
  const API_TEMPLATES_KEY = `${APP_ID}:api-templates:v1`;
  const COURSEBENCH_CACHE_KEY = `${APP_ID}:coursebench:v1`;
  const COURSEBENCH_API_URL = "https://coursebench.org/v1/course/all";
  const COURSEBENCH_ORIGIN = "https://coursebench.org";
  const COURSEBENCH_CACHE_TTL = 6 * 60 * 60 * 1000;
  const COURSEBENCH_RETRY_DELAY = 5 * 60 * 1000;
  const COURSEBENCH_ENOUGH_DATA_THRESHOLD = 3;
  const COURSEBENCH_SCORE_LABELS = ["课程质量", "作业用时", "考核难度", "给分情况"];
  const PLAN_COMPLETION_PATH = "/eams/myPlanCompl.action";
  const PREFERRED_EAMS_LOCALE = "zh_CN";
  const LESSON_ARRAY_NAMES = ["lessonJSONs", "takedLessonsStr", "otherTakedLessonsStr"];
  const BROAD_PLAN_GROUPS = new Set([
    "通识教育课程",
    "人文社科通识课程",
    "自然科学通识课程",
    "专业课程",
    "专业必修",
    "专业选修",
    "本学科选修",
    "毕业要求",
    "总学分"
  ]);
  const CATEGORY_RANK = {
    unknown: 0,
    raw: 40,
    rawCategory: 50,
    studentFallback: 80,
    tableCell: 90,
    tableContext: 100,
    studentPlan: 120
  };
  const COURSE_CATEGORY_PATTERNS = [
    [/跨学院\s*选修(?:\s*方向)?(?:\s*课程)?/, "跨学院选修"],
    [/专业\s*方向\s*必修(?:\s*课程)?/, "专业方向必修"],
    [/专业\s*方向\s*选修(?:\s*课程)?/, "专业方向选修"],
    [/专业\s*方向(?:\s*课程)?/, "专业方向"],
    [/自然科学\s*基础\s*选修(?:\s*课程)?/, "自然科学基础选修"],
    [/人文社科\s*通识\s*课程/, "人文社科通识课程"],
    [/自然科学\s*通识\s*课程/, "自然科学通识课程"],
    [/通识\s*教育\s*课程/, "通识教育课程"],
    [/专业\s*必修(?:\s*课程)?/, "专业必修"],
    [/专业\s*选修(?:\s*课程)?/, "专业选修"],
    [/本学科\s*选修(?:\s*课程)?/, "本学科选修"],
    [/体育\s*兴趣(?:\s*课程)?/, "体育兴趣"],
    [/创新\s*创业(?:\s*课程)?/, "创新创业"],
    [/写作(?:\s*课程)?/, "写作"],
    [/导读(?:\s*课程)?/, "导读"],
    [/任意\s*选修|任选/, "任意选修"],
    [/课程群/, "课程群"],
    [/必修\s*课程/, "必修课程"],
    [/选修\s*课程/, "选修课程"]
  ];
  const ACTIONABLE_PLAN_GROUP_HINT = /课程群|选修|体育兴趣|跨学院|创新创业|写作|导读|专业方向/;
  const GENERIC_PLAN_GROUP_FIELD = /^(课程|课程类别|选修|选修课|必修|必修课|通识|专业|全校|不限|任选)$/;
  const DAYS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const PERIOD_MINUTES = [
    null,
    [8 * 60 + 15, 9 * 60],
    [9 * 60 + 10, 9 * 60 + 55],
    [10 * 60 + 15, 11 * 60],
    [11 * 60 + 10, 11 * 60 + 55],
    [13 * 60, 13 * 60 + 45],
    [13 * 60 + 55, 14 * 60 + 40],
    [15 * 60, 15 * 60 + 45],
    [15 * 60 + 55, 16 * 60 + 40],
    [16 * 60 + 50, 17 * 60 + 35],
    [18 * 60, 18 * 60 + 45],
    [18 * 60 + 55, 19 * 60 + 40],
    [19 * 60 + 50, 20 * 60 + 35],
    [20 * 60 + 45, 21 * 60 + 30]
  ];
  const PERIOD_COUNT = PERIOD_MINUTES.length - 1;
  // Pinyin lookup adapted from tiny-pinyin (MIT): https://github.com/creeperyang/pinyin
  const PINYIN_UNIHANS = "阿哎安肮凹八挀扳邦勹陂奔伻屄边灬憋汃冫癶峬嚓偲参仓撡冊嵾曽叉芆辿伥抄车抻阷吃充抽出欻揣巛刅吹旾逴呲匆凑粗汆崔邨搓咑呆丹当刀嘚扥灯氐甸刁爹丁丟东吺厾耑垖吨多妸诶奀鞥儿发帆匚飞分丰覅仏紑夫旮侅甘冈皋戈给根刯工勾估瓜乖关光归丨呙哈咍佄夯茠诃黒拫亨噷叿齁乎花怀欢巟灰昏吙丌加戋江艽阶巾坕冂丩凥姢噘军咔开刊忼尻匼肎劥空抠扝夸蒯宽匡亏坤扩垃来兰啷捞肋勒崚哩俩奁良撩毟拎伶溜囖龙瞜噜驴娈掠抡罗呣妈埋嫚牤猫么呅门甿咪宀喵乜民名谬摸哞毪嗯拏腉囡囔孬疒娞恁能妮拈娘鸟捏囜宁妞农羺奴女奻疟黁挪喔讴妑拍眅乓抛呸喷匉丕囨剽氕姘乒钋剖仆七掐千呛悄癿亲靑卭丘区峑缺夋呥穣娆惹人扔日茸厹邚挼堧婑瞤捼仨毢三桒掻閪森僧杀筛山伤弰奢申升尸収书刷衰闩双脽吮说厶忪捜苏狻夊孙唆他囼坍汤夲忑熥剔天旫帖厅囲偷凸湍推吞乇穵歪弯尣危昷翁挝乌夕虲仙乡灱些心星凶休吁吅削坃丫恹央幺倻一囙应哟佣优扜囦曰晕帀災兂匨傮则贼怎増扎捚沾张佋蜇贞争之中州朱抓拽专妆隹宒卓乲宗邹租钻厜尊昨兙";
  const PINYIN_PINYINS = "A AI AN ANG AO BA BAI BAN BANG BAO BEI BEN BENG BI BIAN BIAO BIE BIN BING BO BU CA CAI CAN CANG CAO CE CEN CENG CHA CHAI CHAN CHANG CHAO CHE CHEN CHENG CHI CHONG CHOU CHU CHUA CHUAI CHUAN CHUANG CHUI CHUN CHUO CI CONG COU CU CUAN CUI CUN CUO DA DAI DAN DANG DAO DE DEN DENG DI DIAN DIAO DIE DING DIU DONG DOU DU DUAN DUI DUN DUO E EI EN ENG ER FA FAN FANG FEI FEN FENG FIAO FO FOU FU GA GAI GAN GANG GAO GE GEI GEN GENG GONG GOU GU GUA GUAI GUAN GUANG GUI GUN GUO HA HAI HAN HANG HAO HE HEI HEN HENG HM HONG HOU HU HUA HUAI HUAN HUANG HUI HUN HUO JI JIA JIAN JIANG JIAO JIE JIN JING JIONG JIU JU JUAN JUE JUN KA KAI KAN KANG KAO KE KEN KENG KONG KOU KU KUA KUAI KUAN KUANG KUI KUN KUO LA LAI LAN LANG LAO LE LEI LENG LI LIA LIAN LIANG LIAO LIE LIN LING LIU LO LONG LOU LU LV LUAN LVE LUN LUO M MA MAI MAN MANG MAO ME MEI MEN MENG MI MIAN MIAO MIE MIN MING MIU MO MOU MU N NA NAI NAN NANG NAO NE NEI NEN NENG NI NIAN NIANG NIAO NIE NIN NING NIU NONG NOU NU NV NUAN NVE NUN NUO O OU PA PAI PAN PANG PAO PEI PEN PENG PI PIAN PIAO PIE PIN PING PO POU PU QI QIA QIAN QIANG QIAO QIE QIN QING QIONG QIU QU QUAN QUE QUN RAN RANG RAO RE REN RENG RI RONG ROU RU RUA RUAN RUI RUN RUO SA SAI SAN SANG SAO SE SEN SENG SHA SHAI SHAN SHANG SHAO SHE SHEN SHENG SHI SHOU SHU SHUA SHUAI SHUAN SHUANG SHUI SHUN SHUO SI SONG SOU SU SUAN SUI SUN SUO TA TAI TAN TANG TAO TE TENG TI TIAN TIAO TIE TING TONG TOU TU TUAN TUI TUN TUO WA WAI WAN WANG WEI WEN WENG WO WU XI XIA XIAN XIANG XIAO XIE XIN XING XIONG XIU XU XUAN XUE XUN YA YAN YANG YAO YE YI YIN YING YO YONG YOU YU YUAN YUE YUN ZA ZAI ZAN ZANG ZAO ZE ZEI ZEN ZENG ZHA ZHAI ZHAN ZHANG ZHAO ZHE ZHEN ZHENG ZHI ZHONG ZHOU ZHU ZHUA ZHUAI ZHUAN ZHUANG ZHUI ZHUN ZHUO ZI ZONG ZOU ZU ZUAN ZUI ZUN ZUO ".split(" ");
  const PINYIN_EXCEPTIONS = {"曾":"ZENG","沈":"SHEN","嗲":"DIA","碡":"ZHOU","聒":"GUO","炔":"QUE","蚵":"KE","砉":"HUA","嬤":"MO","嬷":"MO","蹒":"PAN","蹊":"XI","丬":"PAN","霰":"XIAN","莘":"XIN","豉":"CHI","饧":"XING","筠":"JUN","长":"CHANG","帧":"ZHEN","峙":"SHI","郍":"NA","芎":"XIONG","谁":"SHUI"};
  const LATIN_SEARCH_RE = /^[a-z0-9]+$/;
  const COURSE_NO_ONLY_QUERY_RE = /^(?:chem|mse|phys|sp|bio|bme|sl|math|cs|ee|si)/;
  const TIMETABLE_ROW_HEIGHT = 30;
  const TIMETABLE_MAX_VISIBLE_LANES = 3;
  let pinyinSupported = null;
  let pinyinCollator = null;
  const pinyinTokenCache = new Map();
  const searchIndexCache = new Map();
  const DEFAULT_STATE = {
    query: "",
    type: "",
    dept: "",
    credit: "",
    day: "",
    period: "",
    gradeRecord: "",
    status: "all",
    availability: "all",
    coursebench: "all",
    onlyFavorites: false,
    hideConflict: false,
    onlyPlanGaps: false,
    showStagedOnTimetable: false,
    showEmptyWeekends: false,
    ignoredPlanGroups: [],
    privacyMode: false,
    theme: "light",
    filtersOpen: false,
    sort: "relevance",
    collapsed: false
  };

  const state = {
    ...DEFAULT_STATE,
    ...readJson(STORAGE_KEY, {}),
    ignoredPlanGroups: uniqueValues(readJson(STORAGE_KEY, {})?.ignoredPlanGroups || [])
  };
  let favorites = new Set(readJson(FAVORITES_KEY, []));
  let planStore = normalizePlanStore(readJson(PLANS_KEY, null));
  let apiTemplates = readJson(API_TEMPLATES_KEY, []);
  const cachedCourseBench = readJson(COURSEBENCH_CACHE_KEY, {});
  let courseBenchCatalog = buildCourseBenchCatalog(cachedCourseBench?.courses);
  let courseBenchFetchedAt = toNumber(cachedCourseBench?.fetchedAt);
  let courseBenchLastAttemptAt = 0;
  let courseBenchLoading = false;
  let courseBenchLoaded = courseBenchCatalog.size > 0;
  let courseBenchError = "";
  let lessonCatalog = new Map();
  let lessons = [];
  let studentCourseCategories = emptyStudentCourseCategories();
  let rowIndex = new Map();
  let rowHeaderCache = new WeakMap();
  let electionState = emptyElectionState();
  let pageMeta = emptyPageMeta();
  let curriculumPlan = emptyCurriculumPlan();
  let curriculumPlanLoading = false;
  let curriculumPlanLoaded = false;
  let curriculumPlanError = "";
  let panel;
  let controls = {};
  let lastSignature = "";
  let renderTimer = null;
  let activeCapture = null;
  let originalSearchResetTimer = null;
  let previewLessonId = "";
  let hoveredTimetableBlock = null;
  let hoveredTimetablePopoverEl = null;
  let pinnedTimetableBlockKey = "";
  let pinnedTimetableOverflowGroups = new Set();
  let timetablePopoverContentMap = new Map();
  let rosterOpen = false;
  let measuredTimetableRowHeight = TIMETABLE_ROW_HEIGHT;
  let timetableResizeObserver = null;
  let themeMediaQuery = null;
  const pendingMutations = new Set();

  if (window.top !== window.self || document.getElementById(`${APP_ID}-panel`)) return;

  ready(init);

  function resolvedThemeMode(mode = state.theme) {
    if (mode === "dark" || mode === "light") return mode;
    return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
  }

  function applyTheme(mode = state.theme) {
    const resolved = resolvedThemeMode(mode);
    document.documentElement.dataset.beamsTheme = resolved;
    document.documentElement.dataset.beamsThemePref = ["light", "dark", "auto"].includes(mode) ? mode : "light";
    const btn = panel?.querySelector('[data-action="cycleTheme"]');
    if (btn) {
      const labelMap = { light: "浅色", dark: "深色", auto: "自动" };
      const iconMap = { light: "☀", dark: "☾", auto: "◐" };
      const pref = document.documentElement.dataset.beamsThemePref;
      btn.textContent = `${iconMap[pref]} ${labelMap[pref]}`;
      btn.title = `当前主题：${labelMap[pref]}（点击切换 浅色 / 深色 / 跟随系统）`;
    }
  }

  function cycleTheme() {
    const order = ["light", "dark", "auto"];
    const next = order[(order.indexOf(state.theme) + 1) % order.length];
    state.theme = next;
    saveState();
    applyTheme(next);
  }

  function init() {
    if (!shouldActivateHelper()) return;
    document.documentElement.dataset.betterEamsVersion = APP_VERSION;
    applyTheme(state.theme);
    if (!themeMediaQuery && window.matchMedia) {
      themeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      themeMediaQuery.addEventListener?.("change", () => {
        if (state.theme === "auto") applyTheme("auto");
      });
    }
    injectStyles();
    if (isElectionPortalPage()) {
      installElectionPortalHelper();
      return;
    }
    if (isRecoverableElectionProblemPage()) {
      installElectionRecoveryPanel();
      return;
    }
    if (!shouldActivatePanel()) return;
    installRequestRecorder();
    exposeDebugApi();
    improveLegacyPage();
    document.documentElement.classList.add("better-eams-full-app");
    createPanel();
    refreshLessons();
    observePageChanges();
  }

  function shouldActivateHelper() {
    return isElectionMainPage() || isElectionPortalPage();
  }

  function shouldActivatePanel() {
    return isElectionMainPage() && !isRecoverableElectionProblemPage();
  }

  function isPlanCompletionPage() {
    return /\/eams\/myPlanCompl\.action(?:[?#]|$)/.test(location.href);
  }

  function isElectionPortalPage() {
    return /\/eams\/stdElectCourse\.action(?:[?#]|$)/.test(location.href);
  }

  function isElectionMainPage() {
    return /\/eams\/stdElectCourse!defaultPage\.action(?:[?#]|$)/.test(location.href);
  }

  function localizedEamsUrl(pathOrUrl) {
    if (/^https?:\/\//i.test(pathOrUrl)) {
      const absolute = new URL(pathOrUrl);
      if (absolute.origin !== location.origin) return absolute.href;
    }
    const url = new URL(pathOrUrl, location.origin);
    if (url.origin === location.origin && /\/eams\//.test(url.pathname)) {
      url.searchParams.set("request_locale", PREFERRED_EAMS_LOCALE);
    }
    return url.href;
  }

  function electionPortalUrl() {
    return localizedEamsUrl("/eams/stdElectCourse.action");
  }

  function isRecoverableElectionProblemPage() {
    if (!isElectionMainPage()) return false;
    const text = cleanText(document.body?.textContent || "");
    if (!text) return false;
    if (document.querySelector("#electableLessonList, #electedLessonList") || /\blessonJSONs\b/.test(text)) return false;
    if (document.querySelector("#error_img, #exceptionStack")) return true;
    return /出错了|Error happened|参数非法|非法参数|连接中断|选课系统连接中断|服务器连接中断|会话.*失效|请重新登录|不在选课时间|未开放|选课轮次不存在|轮次.*不存在|profile|exception/i.test(text);
  }

  function installElectionPortalHelper() {
    if (document.getElementById(`${APP_ID}-portal`)) return;
    const helper = document.createElement("section");
    helper.id = `${APP_ID}-portal`;
    const currentLink = currentPortalEntryLink();
    helper.innerHTML = `
      <div class="beams-portal-main">
        <strong>BetterEAMS 入口助手 <span>v${escapeHtml(APP_VERSION)}</span></strong>
        <span data-role="portal-status">${escapeHtml(currentLink ? "检测到选课入口。旧标签页请优先点“刷新入口并进入”。" : "正在寻找选课入口。")}</span>
      </div>
      <div class="beams-portal-actions">
        <button type="button" data-portal-action="refreshEnter">刷新入口并进入</button>
        <button type="button" data-portal-action="openCurrent" ${currentLink ? "" : "disabled"}>进入当前链接</button>
        <button type="button" data-portal-action="reload">刷新本页</button>
      </div>
    `;
    const host = document.querySelector("body");
    host?.insertBefore(helper, host.firstElementChild);
    document.addEventListener("click", (event) => {
      const link = event.target.closest?.('a[href*="stdElectCourse!defaultPage.action"]');
      if (!link || link.closest(`#${APP_ID}-portal`)) return;
      event.preventDefault();
      refreshPortalEntryAndEnter(helper);
    }, true);
    helper.addEventListener("click", (event) => {
      const button = event.target.closest("[data-portal-action]");
      if (!button) return;
      event.preventDefault();
      const action = button.dataset.portalAction;
      if (action === "refreshEnter") refreshPortalEntryAndEnter(helper);
      if (action === "openCurrent") {
        const url = currentPortalEntryLink();
        if (url) location.assign(appendFreshEntryHint(url));
      }
      if (action === "reload") location.assign(electionPortalUrl());
    });
  }

  function currentPortalEntryLink(root = document) {
    const candidates = [...root.querySelectorAll?.("a[href], button[onclick], input[onclick]") || []];
    const link = candidates
      .map((element) => actionUrlFromElement(element, /stdElectCourse!defaultPage\.action/i) || element.href || "")
      .find((url) => /\/eams\/stdElectCourse!defaultPage\.action/i.test(url));
    return link ? localizedEamsUrl(link) : "";
  }

  async function refreshPortalEntryAndEnter(helper) {
    const status = helper.querySelector('[data-role="portal-status"]');
    const buttons = [...helper.querySelectorAll("button")];
    buttons.forEach((button) => { button.disabled = true; });
    if (status) status.textContent = "正在重新读取 EAMS 入口...";
    try {
      const response = await fetch(electionPortalUrl(), {
        method: "GET",
        credentials: "include",
        headers: { "Accept": "text/html, */*; q=0.01" }
      });
      const html = await response.text();
      const problem = responseProblemText(html);
      if (!response.ok || problem && /登录|连接中断|参数非法|未开放|不在选课时间/.test(problem)) {
        throw new Error(problem || `HTTP ${response.status}`);
      }
      const doc = new DOMParser().parseFromString(html, "text/html");
      const url = currentPortalEntryLink(doc);
      if (!url) throw new Error("没有在入口页找到“进入选课”链接。");
      location.assign(appendFreshEntryHint(url));
    } catch (error) {
      if (status) status.textContent = `入口刷新失败：${error?.message || "EAMS 没有返回入口"}`;
      showActionResult("无法刷新选课入口", `${error?.message || "EAMS 没有返回入口"}\n\n可以刷新准备页后再进入；如果仍然失败，通常是 EAMS 会话断开或选课轮次暂未开放。`, "error");
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  function appendFreshEntryHint(url) {
    const target = new URL(url, location.href);
    target.searchParams.set("request_locale", PREFERRED_EAMS_LOCALE);
    target.searchParams.set("_beamsFresh", String(Date.now()));
    return target.href;
  }

  function installElectionRecoveryPanel() {
    if (document.getElementById(`${APP_ID}-recovery`)) return;
    const problem = responseProblemText(document.body?.innerHTML || document.body?.textContent || "") ||
      "EAMS 返回了异常页面，通常是旧入口参数、会话中断或选课轮次状态变化。";
    const panelNode = document.createElement("section");
    panelNode.id = `${APP_ID}-recovery`;
    panelNode.innerHTML = `
      <div class="beams-recovery-head">
        <strong>BetterEAMS 检测到 EAMS 没有进入选课页</strong>
        <span>v${escapeHtml(APP_VERSION)}</span>
      </div>
      <p>${escapeHtml(problem)}</p>
      <div class="beams-recovery-actions">
        <button type="button" data-recovery-action="portal">重新打开选课准备页</button>
        <button type="button" data-recovery-action="freshEnter">刷新入口并进入</button>
        <button type="button" data-recovery-action="reload">刷新当前页</button>
      </div>
    `;
    document.body?.insertBefore(panelNode, document.body.firstElementChild);
    panelNode.addEventListener("click", (event) => {
      const button = event.target.closest("[data-recovery-action]");
      if (!button) return;
      event.preventDefault();
      const action = button.dataset.recoveryAction;
      if (action === "portal") location.assign(electionPortalUrl());
      if (action === "reload") location.reload();
      if (action === "freshEnter") refreshRecoveryEntryAndEnter(panelNode);
    });
  }

  async function refreshRecoveryEntryAndEnter(node) {
    const helper = {
      querySelector: (selector) => node.querySelector(selector),
      querySelectorAll: (selector) => node.querySelectorAll(selector)
    };
    node.querySelectorAll("button").forEach((button) => { button.disabled = true; });
    await refreshPortalEntryAndEnter(helper);
  }

  function ready(callback) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", callback, { once: true });
    } else {
      callback();
    }
  }

  function getPageWindow() {
    try {
      return typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
    } catch (_) {
      return window;
    }
  }

  function emptyStudentCourseCategories() {
    return {
      available: false,
      byCourseId: new Map(),
      fallback: "",
      source: ""
    };
  }

  // EAMS renders the student-specific plan category by courseId, then falls back to course type 84.
  function parseStudentCourseCategories(pageWindow) {
    const result = emptyStudentCourseCategories();
    const courseTable = pageWindow?.electCourseTable;
    const planMap = courseTable?.planCourseTypeMap;
    const courseTypeMap = courseTable?.courseTypeMap;

    if (planMap && typeof planMap === "object") {
      result.available = true;
      addStudentCourseCategoryEntries(result.byCourseId, planMap);
      if (result.byCourseId.size) result.source = "page-plan-course-type-map";
    }
    result.fallback = courseCategoryMapValue(courseTypeMap, "84");

    const scriptText = [...document.scripts].map((script) => script.textContent || "").join("\n");
    if (!result.available && /\b(?:var\s+)?planCourseTypeMap\s*=/.test(scriptText)) {
      result.available = true;
    }

    const scriptPlanMap = parseCourseCategoryMapAssignments(scriptText, "planCourseTypeMap");
    if (scriptPlanMap.size) {
      for (const [courseId, category] of scriptPlanMap) {
        if (!result.byCourseId.has(courseId)) result.byCourseId.set(courseId, category);
      }
      if (!result.source) result.source = "script-plan-course-type-map";
    }

    if (!result.fallback) {
      result.fallback = parseCourseCategoryMapAssignments(scriptText, "courseTypeMap").get("84") || "";
    }
    return result;
  }

  function addStudentCourseCategoryEntries(target, source) {
    if (!source || typeof source !== "object") return;
    for (const [key, value] of Object.entries(source)) {
      const courseId = asText(key).match(/^t(\d+)$/)?.[1];
      const category = asText(value);
      if (courseId && category) target.set(courseId, category);
    }
  }

  function courseCategoryMapValue(source, courseId) {
    if (!source || typeof source !== "object") return "";
    return asText(source[`t${courseId}`]);
  }

  function parseCourseCategoryMapAssignments(text, variableName) {
    const result = new Map();
    const pattern = new RegExp(`${escapeRegExp(variableName)}\\s*\\[\\s*["']t(\\d+)["']\\s*\\]\\s*=\\s*(["'])((?:\\\\.|[^\\\\])*?)\\2\\s*;`, "g");
    let match;
    while ((match = pattern.exec(text))) {
      const category = decodeJsStringBody(match[3]);
      if (category) result.set(match[1], category);
    }
    return result;
  }

  function decodeJsStringBody(value) {
    return asText(value)
      .replace(/\\u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
      .replace(/\\x([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16)))
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\(["'\\])/g, "$1");
  }

  function refreshLessons() {
    rowHeaderCache = new WeakMap();
    electionState = parseElectionState();
    pageMeta = parsePageMeta();
    studentCourseCategories = parseStudentCourseCategories(getPageWindow());
    const found = collectLessons();
    lessons = mergeIntoCatalog(found.map(normalizeLesson));
    rowIndex = indexRows(lessons);
    attachCurriculumPlanMarks();
    attachCourseBenchRatings();
    lastSignature = pageSignature();
    hideLegacyCourseLists();
    updateFilterOptions();
    render();
    updateDebugState();
    ensureCurriculumPlanLoaded();
    ensureCourseBenchLoaded();
  }

  function emptyElectionState() {
    return {
      electedIds: new Set(),
      electableIds: new Set(),
      preElectIds: new Set(),
      unWithdrawableIds: new Set()
    };
  }

  function emptyPageMeta() {
    return {
      student: [],
      credit: "",
      profile: "",
      profileUrl: ""
    };
  }

  function emptyCurriculumPlan() {
    return {
      hasData: false,
      requiredCourses: [],
      groups: [],
      gaps: [],
      summary: {}
    };
  }

  function parseElectionState() {
    const text = [...document.scripts].map((script) => script.textContent || "").join("\n");
    const state = emptyElectionState();
    collectAssignedLessonIds(text, "electedIds", (value) => /true/i.test(value)).forEach((id) => state.electedIds.add(id));
    collectAssignedLessonIds(text, "electableIds").forEach((id) => state.electableIds.add(id));
    collectAssignedLessonIds(text, "preElectIds").forEach((id) => state.preElectIds.add(id));
    collectAssignedLessonIds(text, "unWithdrawableLessonIds", (value) => /true/i.test(value)).forEach((id) => state.unWithdrawableIds.add(id));
    return state;
  }

  function collectAssignedLessonIds(text, variableName, acceptValue = () => true) {
    const result = new Set();
    const pattern = new RegExp(`${escapeRegExp(variableName)}\\s*\\[\\s*["']l?(\\d+)["']\\s*\\]\\s*=\\s*([^;]+);`, "g");
    let match;
    while ((match = pattern.exec(text))) {
      if (acceptValue(match[2])) result.add(match[1]);
    }
    return result;
  }

  function parsePageMeta() {
    const meta = emptyPageMeta();
    const bodyText = originalPageText();
    const fields = parseMetaFieldsFromText(bodyText);
    const planLink = planProfileLinkElement();
    meta.student = ["学号", "姓名", "年级", "院系", "专业"]
      .map((key) => ({ key, value: fields[key] || "" }))
      .filter((item) => item.value);
    meta.profile = cleanMetaFieldValue(planLink?.textContent || fields["培养方案"] || "") || (planLink ? "我的培养方案" : "");
    meta.profileUrl = planLink?.href ? localizedEamsUrl(planLink.href) : "";
    meta.credit = bodyText.match(/本学期学分上限\s*[:：]?\s*([^\s()（）]+)(?:\s*[（(]\s*已选\s*[:：]?\s*([^)）]+)\s*[)）])?/i)?.slice(1, 3).filter(Boolean).join(" · 已选 ");
    return meta;
  }

  function originalPageText() {
    return [...document.body?.querySelectorAll("body > *") || []]
      .filter((node) => !node.closest(`#${APP_ID}-panel, #${APP_ID}-portal, #${APP_ID}-recovery, .beams-confirm-overlay, .beams-dialog, .beams-toast`))
      .map((node) => cleanText(node.textContent || ""))
      .join(" ");
  }

  function parseMetaFieldsFromText(text) {
    const fields = {};
    const source = cleanText(text).replace(/\s*[:：]\s*/g, "：");
    const keys = ["学号", "姓名", "年级", "院系", "专业", "培养方案"];
    for (const key of keys) {
      const pattern = new RegExp(`${key}：([\\s\\S]*?)(?=(?:${keys.filter((item) => item !== key).join("|")})：|本学期学分上限|$)`);
      const value = cleanMetaFieldValue(pattern.exec(source)?.[1] || "");
      if (value) fields[key] = value;
    }
    return fields;
  }

  function cleanMetaFieldValue(value) {
    return cleanText(value)
      .replace(/^培养方案：?/, "")
      .replace(/\s*(?:必修课程|课程代码|课程序号|课程名称|教师姓名|课程安排|已选\/上限|function\s+\w+)[\s\S]*$/i, "")
      .replace(/\s*(?:修改|查看|详情|进入|打开)\s*$/, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function planProfileLinkElement() {
    return [...document.querySelectorAll('a[href*="myPlan"]')]
      .find((item) => !item.closest(`#${APP_ID}-panel, #${APP_ID}-portal, #${APP_ID}-recovery, .beams-confirm-overlay, .beams-dialog, .beams-toast`));
  }

  function planProfileLink() {
    const link = planProfileLinkElement();
    return link?.href ? localizedEamsUrl(link.href) : "";
  }

  function collectLessons() {
    const pageWindow = getPageWindow();
    const fromWindow = lessonArraysFromWindow(pageWindow);
    const fromScripts = parseLessonsFromScripts();
    const fromTables = parseLessonsFromTables();

    return [...fromWindow, ...fromScripts, ...fromTables];
  }

  function lessonArraysFromWindow(pageWindow) {
    return LESSON_ARRAY_NAMES.flatMap((name) => {
      try {
        const value = pageWindow?.[name];
        return Array.isArray(value) ? value : [];
      } catch (_) {
        return [];
      }
    });
  }

  function parseLessonsFromScripts() {
    const result = [];
    const scripts = [...document.scripts];
    for (const script of scripts) {
      const text = script.textContent || "";
      for (const name of LESSON_ARRAY_NAMES) {
        result.push(...parseLessonArrayAssignments(text, name));
      }
    }
    return result;
  }

  function parseLessonArrayAssignments(text, name) {
    const result = [];
    const assignment = new RegExp(`(?:var\\s+)?${escapeRegExp(name)}\\s*=`, "g");
    let match;
    while ((match = assignment.exec(text))) {
      const start = text.indexOf("[", assignment.lastIndex);
      if (start < 0) continue;
      const end = findMatchingBracket(text, start);
      if (end < 0) continue;

      const source = text.slice(start, end + 1);
      try {
        const parsed = Function(`"use strict"; return (${source});`)();
        if (Array.isArray(parsed)) result.push(...parsed);
      } catch (error) {
        console.warn(`[BetterEAMS] Failed to parse ${name} script.`, error);
      }
      assignment.lastIndex = end + 1;
    }
    return result;
  }

  function findMatchingBracket(text, start) {
    let depth = 0;
    let quote = "";
    let escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (quote) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === quote) {
          quote = "";
        }
        continue;
      }
      if (ch === "'" || ch === "\"" || ch === "`") {
        quote = ch;
      } else if (ch === "[") {
        depth += 1;
      } else if (ch === "]") {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  function parseLessonsFromTables() {
    const result = [];
    const tables = [...document.querySelectorAll("table")];
    for (const table of tables) {
      const rows = [...table.querySelectorAll("tr")];
      if (rows.length < 2) continue;
      const tableText = cleanText(table.textContent);
      if (!/课程名称|课程代码|课程序号/.test(tableText)) continue;

      const headerRow = rows.find((row) => /课程名称|课程代码|课程序号/.test(cleanText(row.textContent)));
      const headerCells = [...(headerRow || rows[0]).children].map((cell) => cleanText(cell.textContent));
      const headers = headerCells.some(Boolean) ? headerCells : [];

      for (const row of rows.slice(1)) {
        const cells = [...row.children].map(tableCellText);
        if (cells.length < 3 || cells.join("").length < 4) continue;
        if (/课程序号|课程代码|课程名称/.test(cells.slice(0, 4).join(" "))) continue;
        const item = lessonFromCells(cells, headers, row);
        if ((item.no || item.code) && item.name) {
          item.__row = row;
          result.push(item);
        }
      }
    }
    return result;
  }

  function lessonFromCells(cells, headers, row) {
    const byHeader = (patterns) => {
      const index = headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
      return index >= 0 ? cells[index] : "";
    };

    const codeLike = cells.find((value) => /^[A-Z]{1,8}\d{2,5}[A-Z]?(?:\.\d+)?$/i.test(value)) || "";
    const creditLike = cells.find((value) => /^\d+(?:\.\d+)?$/.test(value) && Number(value) <= 10) || "";
    const capacity = parseCapacity(byHeader([/已选\/上限|已选.*上限|人数|容量/]) || "");

    const teacherText = byHeader([/教师|老师|主讲/]);
    const cellCategory = byHeader([/^课程类别$|^类别$|^课程性质$|^性质$/]);
    const contextCategory = lessonCategoryFromRow(row, cellCategory);
    const category = contextCategory || cellCategory;
    return {
      ...lessonStateFromRow(row, headers),
      no: byHeader([/^课程序号$|^教学班$|^课号$|^编号$|^Number$/i]) || codeLike,
      code: byHeader([/^课程代码$|^课程号$|^代码$|^Course\s*Code$/i]) || codeLike.replace(/\.\d+$/, ""),
      name: byHeader([/^课程名称$|^名称$|^Course\s*Title$|^Course\s*Name$/i]) || guessNameFromCells(cells, codeLike),
      teachers: teacherText,
      teachDepartName: byHeader([/^开课院系$|^院系$|^部门$|^单位$/]),
      category,
      courseTypeName: category,
      sourceCourseTypeName: cellCategory,
      __categoryRank: contextCategory ? CATEGORY_RANK.tableContext : cellCategory ? CATEGORY_RANK.tableCell : CATEGORY_RANK.unknown,
      __categorySource: contextCategory ? "table-context" : cellCategory ? "table-cell" : "",
      credits: byHeader([/^学分$|^Credits?$/i]) || creditLike,
      gradeRecord: byHeader([/^成绩记录|^成绩记载方式$|^考核方式$|^评分方式$|^等级$/]),
      teachClassName: byHeader([/^面向对象$|^教学班$|^班级$|^专业$|^年级$|^建议修读对象$/]),
      preRequirement: byHeader([/先修|要求|备注/]),
      bstdCount: capacity.count,
      bstdLimit: capacity.limit,
      scheduleText: normalizeScheduleText(byHeader([/^课程安排$|^时间$|^地点$|^上课时间$/])),
      __searchText: cells.join(" "),
      ...lessonLinksFromRow(row, headers, teacherText)
    };
  }

  function tableCellText(cell) {
    if (!cell) return "";
    if (!cell.querySelector("br")) return normalizeScheduleText(cleanText(cell.textContent));
    const clone = cell.cloneNode(true);
    for (const br of clone.querySelectorAll("br")) {
      br.replaceWith(document.createTextNode("；"));
    }
    return normalizeScheduleText(cleanText(clone.textContent));
  }

  function lessonStateFromRow(row, headers) {
    const result = {};
    if (!row) return result;

    const lessonId = lessonIdFromRow(row);
    if (lessonId) {
      result.id = lessonId;
      result.lessonId = lessonId;
    }

    const cells = [...row.children];
    const actionIndex = headers.findIndex((header) => /操作|选课|退课|退选|Action/i.test(header));
    const actionScope = actionIndex >= 0 ? cells[actionIndex] : row;
    const actionText = [
      row.id,
      row.className,
      cleanText(actionScope?.textContent),
      ...[...(actionScope?.querySelectorAll?.("a, button, input") || [])].map((element) => [
        element.getAttribute("operator"),
        element.getAttribute("onclick"),
        element.getAttribute("href"),
        element.value,
        element.title
      ].filter(Boolean).join(" "))
    ].join(" ");

    if (/defaultElected|elected|WITHDRAW|退课|退选|撤销|取消/i.test(actionText)) {
      result.elected = true;
      result.withdrawable = !/unWithdrawable|不可退|禁止退|disabled/i.test(actionText);
    }
    if (/preElect|预选/i.test(actionText)) {
      result.preElect = true;
    }
    if (/operator\s*=\s*["']?(?:ELECT|SELECT|ENROLL)|选课|补选|加入/i.test(actionText)) {
      result.electable = true;
    }

    return result;
  }

  function lessonIdFromRow(row) {
    if (!row) return "";
    const rowId = asText(row.id).match(/(?:^|\b)lesson(\d+)(?:\b|$)/i)?.[1];
    if (rowId) return rowId;

    const source = [
      row.getAttribute("data-lesson-id"),
      row.getAttribute("lessonId"),
      ...[...row.querySelectorAll("a[href], a[onclick], button[onclick], input[onclick]")].map((element) => [
        element.getAttribute("onclick"),
        element.getAttribute("href"),
        element.getAttribute("data-lesson-id"),
        element.getAttribute("lessonId")
      ].filter(Boolean).join(" "))
    ].join(" ");
    return source.match(/lessonId\s*[:=]\s*["']?(\d+)/i)?.[1] ||
      source.match(/syllabusInfoLessonId=(\d+)/i)?.[1] ||
      "";
  }

  function lessonLinksFromRow(row, headers, teacherText) {
    const result = {};
    if (!row) return result;

    const cells = [...row.children];
    const teacherIndex = headers.findIndex((header) => /教师|老师|主讲/.test(header));
    const teacherScope = teacherIndex >= 0 ? cells[teacherIndex] : row;
    const teacherNames = normalizeTeachers(teacherText);
    const teacherLink = [...teacherScope.querySelectorAll("a[href], a[onclick]")].find((anchor) => {
      const href = anchor.getAttribute("href") || "";
      const onclick = anchor.getAttribute("onclick") || "";
      const text = cleanText(anchor.textContent || anchor.title || "");
      return isTeacherLinkCandidate({ teachers: teacherNames }, text, href, onclick);
    });
    if (teacherLink) result.teacherProfileUrl = teacherUrlFromElement(teacherLink);

    const syllabusLink = [...row.querySelectorAll("a[href], a[onclick]")].find((anchor) => {
      const href = anchor.getAttribute("href") || "";
      const onclick = anchor.getAttribute("onclick") || "";
      return /syllabusInfo\.action/i.test(href + onclick);
    });
    if (syllabusLink) result.syllabusUrl = actionUrlFromElement(syllabusLink, /syllabusInfo\.action/i);

    return result;
  }

  function lessonCategoryFromRow(row, cellCategory = "") {
    if (!row) return "";
    const table = row.closest("table");
    const candidates = [];

    candidates.push(...courseCategoryAttributeTexts(row));
    if (table) {
      candidates.push(...courseCategoryAttributeTexts(table));
      candidates.push(cleanText(table.caption?.textContent || ""));
      candidates.push(...courseCategoryNearbyTexts(table));
      candidates.push(...courseCategoryControlTexts(table));
      if (table.id === "electGroupResultsTable") {
        candidates.push(cleanText(document.querySelector("#electDescription")?.textContent || ""));
        candidates.push(...selectedCourseCategoryControlTexts());
      }
      if (table.id === "requiredCourse") candidates.push("专业必修");
    }

    const cellLabel = courseCategoryLabel(cellCategory);
    const seen = new Set();
    for (const candidate of candidates) {
      const text = cleanText(candidate);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      if (!isCourseCategoryContextText(text)) continue;
      const label = courseCategoryLabel(text);
      if (label && label !== cellLabel) return label;
      if (label) return label;
    }
    return "";
  }

  function courseCategoryAttributeTexts(element) {
    if (!element?.getAttribute) return [];
    return [
      "data-category",
      "data-course-category",
      "data-course-type",
      "data-group",
      "data-group-name",
      "title",
      "aria-label"
    ].map((name) => cleanText(element.getAttribute(name) || "")).filter(Boolean);
  }

  function courseCategoryNearbyTexts(element) {
    const texts = [];
    let current = element;
    for (let depth = 0; current && depth < 5; depth += 1, current = current.parentElement) {
      let sibling = current.previousElementSibling;
      for (let count = 0; sibling && count < 8; count += 1, sibling = sibling.previousElementSibling) {
        const text = cleanText(sibling.textContent || "");
        if (isCourseCategoryContextText(text)) texts.push(text);
      }
      const heading = current.parentElement?.querySelector(":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > legend, :scope > .title, :scope > .grid-title, :scope > .elect-title");
      const headingText = cleanText(heading?.textContent || "");
      if (isCourseCategoryContextText(headingText)) texts.push(headingText);
    }
    return texts;
  }

  function courseCategoryControlTexts(element) {
    const texts = [];
    const ids = [];
    for (let current = element; current && current !== document.body; current = current.parentElement) {
      if (current.id) ids.push(current.id);
      const labelledBy = cleanText(current.getAttribute?.("aria-labelledby") || "");
      if (labelledBy) ids.push(labelledBy);
    }
    for (const id of uniqueValues(ids)) {
      const escaped = cssEscape(id);
      const controls = [
        ...document.querySelectorAll(`[href="#${escaped}"], [aria-controls="${escaped}"], [data-target="#${escaped}"], [data-target="${escaped}"]`),
        document.getElementById(id)
      ].filter(Boolean);
      for (const control of controls) {
        const text = cleanText(control.textContent || control.getAttribute?.("title") || control.getAttribute?.("aria-label") || "");
        if (isCourseCategoryContextText(text)) texts.push(text);
      }
    }
    return texts;
  }

  function selectedCourseCategoryControlTexts() {
    const texts = [];
    for (const option of document.querySelectorAll("select option:checked")) {
      const text = cleanText(option.textContent || "");
      if (isCourseCategoryContextText(text)) texts.push(text);
    }
    for (const input of document.querySelectorAll("input[type='radio']:checked, input[type='checkbox']:checked")) {
      const id = input.id ? cssEscape(input.id) : "";
      const label = input.closest("label") || (id ? document.querySelector(`label[for="${id}"]`) : null);
      const text = cleanText(label?.textContent || input.getAttribute("title") || "");
      if (isCourseCategoryContextText(text)) texts.push(text);
    }
    return texts;
  }

  function isCourseCategoryContextText(text) {
    const value = cleanText(text);
    if (!value || value.length > 260) return false;
    if (/课程序号|课程代码|课程名称|教师姓名|已选\/上限|课程安排/.test(value)) return false;
    return Boolean(courseCategoryLabel(value));
  }

  function courseCategoryLabel(text) {
    const value = cleanText(text);
    if (!value) return "";
    for (const [pattern, label] of COURSE_CATEGORY_PATTERNS) {
      if (pattern.test(value)) return label;
    }
    return "";
  }

  function guessNameFromCells(cells, codeLike) {
    const candidates = cells.filter((value) => value && value !== codeLike && !/^\d+(?:\.\d+)?$/.test(value));
    return candidates.sort((a, b) => b.length - a.length)[0] || "";
  }

  function normalizeLesson(raw, index) {
    const arrangeInfo = Array.isArray(raw.arrangeInfo) ? raw.arrangeInfo : [];
    const rawId = asText(raw.id || raw.lessonId || "");
    const code = asText(raw.code || raw.courseCode || raw.no).replace(/\.\d+$/, "");
    const no = asText(raw.no || raw.lessonNo || raw.code || code);
    const categoryInfo = normalizeLessonCategory(raw);
    const category = categoryInfo.value || "未分类";
    const dept = asText(raw.teachDepartName || raw.department || raw.dept || "未标明院系");
    const teachers = normalizeTeachers(raw.teachers || raw.teacherName || raw.teacher || "");
    const bLimit = toNumber(raw.bstdLimit);
    const bCount = toNumber(raw.bstdCount);
    const yLimit = toNumber(raw.ystdLimit);
    const yCount = toNumber(raw.ystdCount);
    const limit = bLimit + yLimit;
    const count = bCount + yCount;
    const hasCapacity = limit > 0;
    const available = hasCapacity ? limit - count : null;

    const hasStateId = Boolean(rawId);
    const elected = raw.elected === true || (hasStateId && electionState.electedIds.has(rawId));
    const preElect = raw.preElect === true || (hasStateId && electionState.preElectIds.has(rawId));
    const electable = raw.electable === true || (hasStateId && raw.electable !== false && (electionState.electableIds.size === 0 || electionState.electableIds.has(rawId) || elected || preElect));
    const withdrawable = hasStateId ? raw.withdrawable !== false && !electionState.unWithdrawableIds.has(rawId) : raw.withdrawable;

    const item = {
      id: rawId || no || `${code}-${index}`,
      rawId,
      lessonId: rawId,
      raw,
      row: raw.__row || null,
      no,
      code,
      name: asText(raw.name || raw.courseName || ""),
      credits: toNumber(raw.credits),
      category,
      categorySource: categoryInfo.source,
      categorySourceRank: categoryInfo.rank,
      sourceCourseTypeName: asText(raw.sourceCourseTypeName || raw.courseTypeName || raw.courseType || ""),
      dept,
      teachers,
      gradeRecord: asText(raw.gradeRecord || raw.examModeName || raw.scoreType || ""),
      campus: asText(raw.campusName || raw.campus || ""),
      courseMoldName: asText(raw.courseMoldName || ""),
      teachClassName: asText(raw.teachClassName || ""),
      preRequirement: asText(raw.preRequirement || ""),
      similarcourses: asText(raw.similarcourses || ""),
      remark: asText(raw.remark || ""),
      scheduled: raw.scheduled !== false,
      elected,
      preElect,
      electable,
      withdrawable,
      bLimit,
      bCount,
      yLimit,
      yCount,
      limit,
      count,
      available,
      hasCapacity,
      arrangeInfo,
      scheduleText: formatSchedule(arrangeInfo) || asText(raw.scheduleText),
      syllabusUrl: asText(raw.syllabusUrl),
      teacherProfileUrl: asText(raw.teacherProfileUrl),
      searchExtras: asText(raw.__searchText)
    };
    rebuildLessonSearchData(item);
    return item;
  }

  function normalizeLessonCategory(raw = {}) {
    const explicitRank = Number(raw.__categoryRank);
    const rankedValue = (value, fallbackRank, source) => ({
      value: asText(value),
      rank: Number.isFinite(explicitRank) ? explicitRank : fallbackRank,
      source: asText(raw.__categorySource || source)
    });
    const candidates = [
      studentCourseCategoryForRaw(raw),
      rankedValue(raw.category, CATEGORY_RANK.rawCategory, "category"),
      rankedValue(raw.displayCategory || raw.electionCategory, CATEGORY_RANK.rawCategory, "display-category"),
      rankedValue(raw.courseTypeName, CATEGORY_RANK.raw, "courseTypeName"),
      rankedValue(raw.type || raw.courseType, CATEGORY_RANK.raw, "courseType")
    ].filter((item) => item && item.value && item.value !== "未分类");
    candidates.sort((a, b) => b.rank - a.rank);
    return candidates[0] || { value: "", rank: CATEGORY_RANK.unknown, source: "" };
  }

  function studentCourseCategoryForRaw(raw = {}) {
    if (!studentCourseCategories.available) return null;
    const courseId = asText(raw.courseId || raw.course?.id).match(/\d+/)?.[0] || "";
    const category = courseId ? studentCourseCategories.byCourseId.get(courseId) : "";
    if (category) {
      return {
        value: category,
        rank: CATEGORY_RANK.studentPlan,
        source: "planCourseTypeMap"
      };
    }
    if (courseId && studentCourseCategories.fallback) {
      return {
        value: studentCourseCategories.fallback,
        rank: CATEGORY_RANK.studentFallback,
        source: "planCourseTypeMap-fallback"
      };
    }
    return null;
  }

  function normalizeTeachers(value) {
    if (Array.isArray(value)) return value.map(asText).filter(Boolean);
    return asText(value).split(/[,，;；、]+/).map((item) => item.trim()).filter(Boolean);
  }

  function rebuildLessonSearchData(item) {
    if (!item) return;
    item.searchIndex = {
      all: buildSearchIndex([
        item.searchExtras,
        item.no,
        item.code,
        item.name,
        item.category,
        item.sourceCourseTypeName,
        item.dept,
        item.teachers?.join(" "),
        item.gradeRecord,
        item.courseMoldName,
        item.teachClassName,
        item.preRequirement,
        item.similarcourses,
        item.remark,
        item.campus,
        item.scheduleText
      ].join(" ")),
      name: buildSearchIndex(item.name),
      no: buildSearchIndex(item.no),
      code: buildSearchIndex(`${item.no} ${item.code}`),
      teachers: buildSearchIndex(item.teachers?.join(" ")),
      category: buildSearchIndex(item.category),
      dept: buildSearchIndex(item.dept)
    };
    item.searchText = item.searchIndex.all.plain;
  }

  function dedupeLessons(items) {
    const seen = new Map();
    const result = [];
    for (const item of items) {
      const key = lessonKey(item);
      const existing = seen.get(key);
      if (existing) {
        mergeLesson(existing, item);
        continue;
      }
      seen.set(key, item);
      result.push(item);
    }
    return result;
  }

  function mergeIntoCatalog(items) {
    const merged = dedupeLessons(items);
    for (const item of merged) {
      const key = lessonKey(item);
      const existing = lessonCatalog.get(key);
      if (existing) {
        mergeLesson(existing, item);
      } else {
        lessonCatalog.set(key, item);
      }
    }
    return dedupeLessons([...lessonCatalog.values()]);
  }

  function lessonKey(item) {
    if (item.no) return `no:${normalizeSearchText(item.no)}`;
    if (item.code && item.name) return `code-name:${normalizeSearchText(item.code)}:${normalizeSearchText(item.name)}`;
    return `id:${item.id || item.name}`;
  }

  function mergeLesson(target, source) {
    if (source.row && document.contains(source.row)) target.row = source.row;
    if (source.raw) target.raw = mergeRawLesson(target.raw, source.raw);
    if (source.rawId) {
      target.rawId = source.rawId;
      target.lessonId = source.lessonId || source.rawId;
    }
    if (source.searchExtras && !normalizeSearchText(target.searchExtras).includes(normalizeSearchText(source.searchExtras))) {
      target.searchExtras = `${asText(target.searchExtras)} ${source.searchExtras}`.trim();
    }
    mergeLessonCategory(target, source);
    if (source.teachers?.length && !target.teachers?.length) target.teachers = source.teachers;
    if (source.arrangeInfo?.length && !target.arrangeInfo?.length) target.arrangeInfo = source.arrangeInfo;
    for (const key of ["teachClassName", "preRequirement", "remark", "similarcourses", "scheduleText", "syllabusUrl", "teacherProfileUrl"]) {
      if (!target[key] && source[key]) target[key] = source[key];
    }
    for (const key of ["name", "no", "code", "dept", "gradeRecord", "campus", "courseMoldName"]) {
      if ((!target[key] || /未分类|未标明院系/.test(target[key]) || isPlaceholderLessonName(target, key)) && source[key]) target[key] = source[key];
    }
    for (const key of ["scheduled"]) {
      if (source[key] !== undefined) target[key] = source[key];
    }
    if (hasReliableState(source)) {
      for (const key of ["elected", "preElect", "electable", "withdrawable"]) {
        if (source[key] !== undefined) target[key] = source[key];
      }
    }
    if (source.hasCapacity) {
      target.bLimit = source.bLimit;
      target.bCount = source.bCount;
      target.yLimit = source.yLimit;
      target.yCount = source.yCount;
      target.limit = source.limit;
      target.count = source.count;
      target.available = source.available;
      target.hasCapacity = source.hasCapacity;
    }
    rebuildLessonSearchData(target);
  }

  function mergeLessonCategory(target, source) {
    const sourceCategory = asText(source.category);
    if (!sourceCategory || sourceCategory === "未分类") return;

    const targetCategory = asText(target.category);
    const sourceRank = lessonCategoryRank(source);
    const targetRank = lessonCategoryRank(target);
    const shouldReplace = !targetCategory ||
      targetCategory === "未分类" ||
      sourceRank > targetRank ||
      sourceRank === targetRank && source.row && document.contains(source.row) && !(target.row && document.contains(target.row));

    if (shouldReplace) {
      target.category = sourceCategory;
      target.categorySource = source.categorySource || target.categorySource || "";
      target.categorySourceRank = sourceRank;
    }

    target.categoryCandidates = uniqueValues([
      ...(Array.isArray(target.categoryCandidates) ? target.categoryCandidates : []),
      targetCategory,
      sourceCategory
    ]);
  }

  function lessonCategoryRank(item) {
    const rank = Number(item?.categorySourceRank);
    if (Number.isFinite(rank)) return rank;
    if (item?.row && document.contains(item.row)) return CATEGORY_RANK.tableCell;
    return CATEGORY_RANK.raw;
  }

  function hasReliableState(item) {
    return Boolean(item.rawId || item.lessonId || (item.raw && (item.raw.id || item.raw.lessonId)));
  }

  function mergeRawLesson(targetRaw = {}, sourceRaw = {}) {
    const targetScore = rawRichness(targetRaw);
    const sourceScore = rawRichness(sourceRaw);
    const merged = sourceScore >= targetScore ? { ...targetRaw, ...sourceRaw } : { ...sourceRaw, ...targetRaw };
    for (const key of ["teacherProfileUrl", "syllabusUrl", "teacherUrl", "teacherHomePage", "teacherHomepage", "teacherIntroUrl", "teacherLink"]) {
      if (sourceRaw[key] && !merged[key]) merged[key] = sourceRaw[key];
      if (targetRaw[key] && !merged[key]) merged[key] = targetRaw[key];
    }
    if (sourceRaw.__row && document.contains(sourceRaw.__row)) merged.__row = sourceRaw.__row;
    else if (targetRaw.__row && document.contains(targetRaw.__row)) merged.__row = targetRaw.__row;
    return merged;
  }

  function rawRichness(raw = {}) {
    let score = 0;
    if (raw.id || raw.lessonId) score += 20;
    if (Array.isArray(raw.arrangeInfo) && raw.arrangeInfo.length) score += 12;
    if (raw.name || raw.courseName) score += 4;
    if (raw.bstdLimit || raw.ystdLimit) score += 3;
    if (raw.teacherProfileUrl || raw.syllabusUrl) score += 2;
    return score;
  }

  function buildCourseBenchCatalog(courses) {
    const byCode = new Map();
    const byName = new Map();
    if (Array.isArray(courses)) {
      for (const raw of courses) {
        const course = normalizeCourseBenchCourse(raw);
        if (!course) continue;
        const prevCode = byCode.get(course.code);
        if (!prevCode || course.commentCount > prevCode.commentCount) byCode.set(course.code, course);
        const nameKey = normalizeCourseBenchName(course.name);
        if (nameKey) {
          const prevName = byName.get(nameKey);
          if (!prevName || course.commentCount > prevName.commentCount) byName.set(nameKey, course);
        }
      }
    }
    return { byCode, byName, size: byCode.size };
  }

  function normalizeCourseBenchName(value) {
    return cleanText(value)
      .toLowerCase()
      .replace(/[\s()（）《》\-—:：·,，.。!！?？]+/g, "");
  }

  function normalizeCourseBenchCourse(raw) {
    if (!raw || typeof raw !== "object") return null;
    const id = toNumber(raw.id);
    const code = normalizeCourseCode(raw.code);
    const sourceScores = Array.isArray(raw.score) ? raw.score : raw.scores;
    if (!id || !code || !Array.isArray(sourceScores) || sourceScores.length < 4) return null;
    const scores = sourceScores.slice(0, 4).map((value) => {
      const score = Number(value);
      return Number.isFinite(score) ? Math.min(5, Math.max(0, score)) : 0;
    });
    const average = scores.reduce((sum, value) => sum + value, 0) / scores.length;
    return {
      id,
      code,
      rawCode: asText(raw.code) || code,
      name: asText(raw.name),
      scores,
      average,
      gradingScore: scores[3],
      commentCount: Math.max(0, toNumber(raw.comment_num ?? raw.commentCount))
    };
  }

  function attachCourseBenchRatings() {
    for (const item of lessons) {
      const itemCodes = uniqueValues([item.code, item.no, item.raw?.code, item.raw?.courseCode]
        .map(normalizeCourseCode)
        .filter(Boolean));
      let rating = null;
      let matchedByName = false;
      for (const code of itemCodes) {
        const hit = courseBenchCatalog.byCode?.get(code);
        if (hit) {
          rating = hit;
          break;
        }
      }
      if (!rating && item.name) {
        const nameKey = normalizeCourseBenchName(item.name);
        const hit = nameKey ? courseBenchCatalog.byName?.get(nameKey) : null;
        if (hit) {
          rating = hit;
          matchedByName = true;
        }
      }
      item.courseBenchRating = rating ? { ...rating, matchedByName } : null;
    }
  }

  async function ensureCourseBenchLoaded(force = false) {
    const now = Date.now();
    const cacheFresh = courseBenchCatalog.size > 0 && now - courseBenchFetchedAt < COURSEBENCH_CACHE_TTL;
    const retryCoolingDown = courseBenchError && now - courseBenchLastAttemptAt < COURSEBENCH_RETRY_DELAY;
    if (courseBenchLoading || (!force && (cacheFresh || retryCoolingDown))) return;

    const gmReq = typeof GM_xmlhttpRequest === "function" ?
      GM_xmlhttpRequest :
      typeof GM === "object" && typeof GM?.xmlHttpRequest === "function" ? GM.xmlHttpRequest.bind(GM) : null;
    if (!gmReq && /eams\.shanghaitech\.edu\.cn/i.test(location.hostname)) {
      return;
    }

    courseBenchLastAttemptAt = now;
    courseBenchLoading = true;
    courseBenchError = "";
    try {
      const courses = await requestCourseBenchCourses(gmReq);
      const catalog = buildCourseBenchCatalog(courses);
      if (!catalog.size) throw new Error("CourseBench 没有返回课程数据");

      courseBenchCatalog = catalog;
      courseBenchFetchedAt = Date.now();
      courseBenchLoaded = true;
      writeJson(COURSEBENCH_CACHE_KEY, {
        fetchedAt: courseBenchFetchedAt,
        courses: [...catalog.byCode.values()].map((c) => ({
          id: c.id,
          code: c.rawCode || c.code,
          name: c.name,
          scores: c.scores,
          commentCount: c.commentCount
        }))
      });
    } catch (error) {
      courseBenchError = error?.message || "读取失败";
      console.warn("[BetterEAMS] Failed to read CourseBench ratings.", error);
    } finally {
      courseBenchLoading = false;
      attachCourseBenchRatings();
      render();
      updateDebugState();
    }
  }

  function requestCourseBenchCourses(gmReq) {
    if (gmReq) {
      return new Promise((resolve, reject) => {
        gmReq({
          method: "GET",
          url: COURSEBENCH_API_URL,
          headers: { "Accept": "application/json" },
          anonymous: true,
          timeout: 15000,
          onload: (response) => {
            if (response.status < 200 || response.status >= 300) {
              reject(new Error(`CourseBench HTTP ${response.status}`));
              return;
            }
            try {
              const payload = JSON.parse(response.responseText || "{}");
              if (payload.error || !Array.isArray(payload.data)) throw new Error("CourseBench 响应格式异常");
              resolve(payload.data);
            } catch (error) {
              reject(error);
            }
          },
          onerror: () => reject(new Error("无法连接 CourseBench")),
          ontimeout: () => reject(new Error("CourseBench 请求超时"))
        });
      });
    }

    return fetch(COURSEBENCH_API_URL, {
      method: "GET",
      credentials: "omit",
      headers: { "Accept": "application/json" }
    }).then(async (response) => {
      if (!response.ok) throw new Error(`CourseBench HTTP ${response.status}`);
      const payload = await response.json();
      if (payload.error || !Array.isArray(payload.data)) throw new Error("CourseBench 响应格式异常");
      return payload.data;
    });
  }

  async function ensureCurriculumPlanLoaded(force = false) {
    if (isPlanCompletionPage()) return;
    if (curriculumPlanLoading || (curriculumPlanLoaded && !force)) return;

    curriculumPlanLoading = true;
    curriculumPlanError = "";
    render();
    try {
      const response = await fetch(localizedEamsUrl(PLAN_COMPLETION_PATH), {
        method: "GET",
        credentials: "include",
        headers: { "Accept": "text/html, */*; q=0.01" }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      const documentFromPlan = new DOMParser().parseFromString(html, "text/html");
      curriculumPlan = parseCurriculumPlanDocument(documentFromPlan);
      curriculumPlanLoaded = true;
    } catch (error) {
      curriculumPlanError = error?.message || "读取失败";
      curriculumPlan = emptyCurriculumPlan();
      console.warn("[BetterEAMS] Failed to read plan completion page.", error);
    } finally {
      curriculumPlanLoading = false;
      attachCurriculumPlanMarks();
      render();
      updateDebugState();
    }
  }

  function parseCurriculumPlanDocument(root) {
    const planTable = findPlanCompletionTable(root);
    if (!planTable) return emptyCurriculumPlan();

    const rows = [...planTable.querySelectorAll("tr")];
    const headerIndex = rows.findIndex((row) => /课程序号|课程名称|要求学分|是否通过/.test(cleanText(row.textContent)));
    const contentRows = rows.slice(Math.max(headerIndex + 1, 0));
    const requiredCourses = [];
    const groups = [];

    for (const row of contentRows) {
      const cells = [...row.children].map((cell) => cleanText(cell.textContent));
      if (isPlanCourseRow(cells)) {
        const course = parsePlanCourseRow(cells);
        if (course) requiredCourses.push(course);
      } else if (isPlanGroupRow(cells)) {
        const group = parsePlanGroupRow(cells);
        if (group) groups.push(group);
      }
    }

    const gaps = [
      ...requiredCourses.filter((item) => item.missing).map((item) => ({ ...item, kind: "required" })),
      ...groups.filter((item) => item.missingCredit > 0 || item.missingCourses > 0).map((item) => ({ ...item, kind: "group" }))
    ];

    return {
      hasData: Boolean(requiredCourses.length || groups.length),
      requiredCourses,
      groups,
      gaps,
      summary: parsePlanSummary(root)
    };
  }

  function findPlanCompletionTable(root) {
    return [...root.querySelectorAll("table")].find((table) => {
      const text = cleanText(table.textContent);
      const hasCourseColumns = /课程序号|课程名称/.test(text) || /\bNumber\b/.test(text) && /Course\s*Title/i.test(text);
      const hasCreditColumns = /要求学分/.test(text) || /Required\s*Credits?|Credits?\s*Required/i.test(text);
      const hasPassedColumn = /是否通过|Passed/i.test(text);
      return hasCourseColumns && hasCreditColumns && hasPassedColumn;
    }) || null;
  }

  function parsePlanSummary(root) {
    const infoTable = [...root.querySelectorAll("table")].find((table) => /要求学分\/完成学分\/实修学分|审核结果/.test(cleanText(table.textContent)));
    if (!infoTable) return {};
    const text = cleanText(infoTable.textContent);
    return {
      creditsText: text.match(/要求学分\/完成学分\/实修学分:\s*([\d./\s]+)/)?.[1]?.trim() || "",
      auditText: text.match(/审核结果:\s*([^审]+?)(?:审核时间:|$)/)?.[1]?.trim() || ""
    };
  }

  function isPlanCourseRow(cells) {
    return cells.length >= 8 && Boolean(normalizeCourseCode(cells[1])) && cells[2] && /^\d+(?:\.\d+)?$/.test(cells[3] || "");
  }

  function isPlanGroupRow(cells) {
    if (cells.length < 5) return false;
    if (normalizeCourseCode(cells[1])) return false;
    if (!cleanPlanGroupTitle(cells[0])) return false;
    const hasCreditColumns = /^\d+(?:\.\d+)?$/.test(cells[1] || "") && /^\d+(?:\.\d+)?$/.test(cells[2] || "");
    return hasCreditColumns && /缺\s*\d|未完成|否/.test(planGroupStatusCell(cells));
  }

  function parsePlanCourseRow(cells) {
    const required = toNumber(cells[3]);
    const completed = toNumber(cells[4]);
    const actual = toNumber(cells[5]);
    const status = cells[7] || "";
    const remark = cells[8] || "";
    return {
      code: asText(cells[1]),
      name: asText(cells[2]),
      required,
      completed,
      actual,
      status,
      remark,
      missing: isPlanCourseMissing(status, required, completed, remark)
    };
  }

  function parsePlanGroupRow(cells) {
    const title = cleanPlanGroupTitle(cells[0]);
    const required = toNumber(cells[1]);
    const completed = toNumber(cells[2]);
    const actual = toNumber(cells[3]);
    const status = planGroupStatusCell(cells);
    const missing = parsePlanMissingText(status, required, completed);
    if (!title) return null;
    return {
      category: title,
      actionable: isActionablePlanGroup(title, status),
      required,
      completed,
      actual,
      limitText: status,
      missingCredit: missing.credit,
      missingCourses: missing.courses,
      missing: missing.credit || missing.courses || 0,
      unit: missing.courses ? "course" : "credit",
      matchers: { codes: [], names: [] }
    };
  }

  function planGroupStatusCell(cells) {
    return cells.find((cell) => /缺\s*\d|未完成|否/.test(cell)) || cells[5] || cells[cells.length - 1] || "";
  }

  function isActionablePlanGroup(title, status = "") {
    const category = cleanPlanGroupTitle(title);
    if (!category || BROAD_PLAN_GROUPS.has(category)) return false;
    if (/缺\s*\d/.test(status)) return true;
    return ACTIONABLE_PLAN_GROUP_HINT.test(category);
  }

  function isPlanCourseMissing(status, required, completed, remark = "") {
    const text = cleanText(`${status} ${remark}`);
    if (/在读|on\s*reading|taking/i.test(text)) return false;
    if (/^(yes|passed)$/i.test(text) || /是|通过|已完成|完成/.test(text) && completed >= required && required > 0) return false;
    if (/^(no|failed|unpassed)$/i.test(text) || /否|未通过|未修|未完成|缺/.test(text)) return true;
    return required > 0 && completed < required;
  }

  function parsePlanMissingText(text, required, completed) {
    const source = cleanText(text);
    const creditMatch = source.match(/缺\s*(\d+(?:\.\d+)?)\s*分/);
    const courseMatch = source.match(/缺\s*(\d+(?:\.\d+)?)\s*门/) ||
      source.match(/Lost\s*(\d+(?:\.\d+)?)\s*Courses?/i);
    return {
      credit: creditMatch ? Number(creditMatch[1]) : Math.max(0, (required || 0) - (completed || 0)),
      courses: courseMatch ? Number(courseMatch[1]) : 0
    };
  }

  function cleanPlanGroupTitle(value) {
    return cleanText(value)
      .replace(/^[一二三四五六七八九十]+[、.\s]*/, "")
      .replace(/^\(?[一二三四五六七八九十]+\)?[、.\s]*/, "")
      .replace(/^\d+(?:\.\d+)*\s*/, "")
      .replace(/\s+/g, "")
      .replace(/[（(].*$/, "")
      .trim();
  }

  function planCourseMatchers(text) {
    const source = cleanText(text);
    const codes = uniqueValues([...source.matchAll(/[A-Z]{1,8}\d{2,5}[A-Z]?(?:\.\d+)?/gi)].map((match) => normalizeCourseCode(match[0])).filter(Boolean));
    const names = uniqueValues(source.split(/[、,，;；/｜|（）()\[\]【】<>《》\s]+/)
      .map((item) => cleanText(item))
      .filter((item) => item.length >= 2 && item.length <= 40 && !normalizeCourseCode(item) && !/^(课程|可选|任选|或|和|及|以及|全校)$/.test(item)));
    return { codes, names };
  }

  function attachCurriculumPlanMarks() {
    for (const item of lessons) {
      item.planMatches = [];
    }
    if (!curriculumPlan.gaps.length) return;

    for (const gap of curriculumPlan.gaps) {
      for (const item of lessons) {
        const match = curriculumPlanMatchForGap(item, gap);
        if (match) item.planMatches.push(match);
      }
    }

    for (const item of lessons) {
      item.planMatches = prioritizedCurriculumPlanMatches(item.planMatches);
    }
  }

  function curriculumPlanMatchForGap(item, gap) {
    if (gap.kind === "required") {
      if (!requiredPlanCourseMatches(item, gap)) return null;
      return {
        kind: "required",
        priority: 0,
        label: "培养方案待修",
        title: `培养方案待修：${gap.name || gap.code || item.name}`
      };
    }

    if (gap.kind === "group") {
      if (!gap.actionable) return null;
      if (item.elected || item.preElect) return null;
      if (!electivePlanGroupMatches(item, gap)) return null;
      return {
        kind: "group",
        category: gap.category || "",
        priority: planGroupMatchPriority(gap),
        generic: isGenericPlanGroup(gap),
        label: `${gap.category || "培养方案"}差${formatPlanGapMissing(gap)}`,
        title: `${gap.category || "培养方案类别"}：${gap.limitText || planGapLabel(gap)}`
      };
    }

    return null;
  }

  function curriculumPlanMatches(item) {
    const all = Array.isArray(item.planMatches) ? item.planMatches : [];
    const ignored = new Set(Array.isArray(state.ignoredPlanGroups) ? state.ignoredPlanGroups : []);
    if (!ignored.size) return all;
    return all.filter((match) => !(match.kind === "group" && match.category && ignored.has(match.category)));
  }

  function prioritizedCurriculumPlanMatches(matches = []) {
    const unique = [];
    const seen = new Set();
    for (const match of matches) {
      const key = `${match.kind}:${match.label}:${match.title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(match);
    }

    const hasSpecific = unique.some((match) => !match.generic);
    return unique
      .filter((match) => !hasSpecific || !match.generic)
      .sort((a, b) => (a.priority || 50) - (b.priority || 50) || a.label.localeCompare(b.label, "zh-Hans-CN"));
  }

  function hasCurriculumPlanGap(item) {
    return curriculumPlanMatches(item).length > 0;
  }

  function requiredPlanCourseMatches(item, requirement) {
    const wantedCode = normalizeCourseCode(requirement.code);
    const itemCodes = [item.code, item.no, item.raw?.code, item.raw?.courseCode, item.raw?.no]
      .map(normalizeCourseCode)
      .filter(Boolean);
    if (wantedCode && itemCodes.includes(wantedCode)) return true;

    const wantedName = normalizeSearchText(requirement.name);
    const itemName = normalizeSearchText(item.name);
    return Boolean(wantedName && itemName && (itemName === wantedName || itemName.includes(wantedName) || wantedName.includes(itemName)));
  }

  function electivePlanGroupMatches(item, group) {
    const itemCodes = [item.code, item.no, item.raw?.code, item.raw?.courseCode, item.raw?.no]
      .map(normalizeCourseCode)
      .filter(Boolean);
    if (group.matchers?.codes?.length && group.matchers.codes.some((code) => itemCodes.includes(code))) return true;

    const itemName = normalizeSearchText(item.name);
    if (group.matchers?.names?.length && group.matchers.names.some((name) => itemName.includes(normalizeSearchText(name)))) return true;

    if (group.matchers?.codes?.length || group.matchers?.names?.length) return false;

    const groupName = normalizeSearchText(group.category);
    if (!groupName) return false;
    return planGroupMatchFields(item)
      .some((value) => fieldMatchesPlanGroup(value, groupName));
  }

  function normalizeCourseCode(value) {
    const normalized = asText(value).toUpperCase().replace(/\.\d+$/, "").replace(/[^A-Z0-9]/g, "");
    return /[A-Z]/.test(normalized) && /\d/.test(normalized) ? normalized : "";
  }

  function isGenericPlanGroup(group) {
    return /任意选修|任选/.test(cleanPlanGroupTitle(group.category));
  }

  function planGroupMatchPriority(group) {
    const category = cleanPlanGroupTitle(group.category);
    if (/任意选修|任选/.test(category)) return 80;
    if (/跨学院选修/.test(category)) return 45;
    if (/课程群|体育兴趣|专业方向必修|自然科学基础选修/.test(category)) return 20;
    if (/选修/.test(category)) return 35;
    return 50;
  }

  function planGroupMatchFields(item) {
    return [
      item.category,
      item.courseMoldName,
      item.teachClassName,
      item.raw?.courseTypeName,
      item.raw?.courseType,
      item.raw?.courseKindName,
      item.raw?.moduleName
    ]
      .map(cleanPlanGroupTitle)
      .map(normalizeSearchText)
      .filter((value) => value && !GENERIC_PLAN_GROUP_FIELD.test(value));
  }

  function fieldMatchesPlanGroup(field, groupName) {
    if (!field || !groupName) return false;
    if (field === groupName) return true;
    if (field.length >= 4 && groupName.includes(field)) return true;
    if (groupName.length >= 4 && field.includes(groupName)) return true;
    return false;
  }

  function indexRows(items) {
    const rows = [...document.querySelectorAll("tr")].filter((row) => row.children.length >= 3);
    const map = new Map();

    for (const item of items) {
      if (item.row && document.contains(item.row)) {
        map.set(item.id, item.row);
        continue;
      }
      const candidates = rows.filter((row) => {
        const text = normalizeSearchText(row.textContent || "");
        return (item.no && text.includes(normalizeSearchText(item.no))) ||
          (item.code && item.name && text.includes(normalizeSearchText(item.code)) && text.includes(normalizeSearchText(item.name))) ||
          (item.name && text.includes(normalizeSearchText(item.name)));
      });
      if (candidates[0]) map.set(item.id, candidates[0]);
    }

    for (const [id, row] of map) {
      row.dataset.betterEamsLessonId = id;
      [...row.children].forEach((cell) => {
        const text = cleanText(cell.textContent);
        if (text && !cell.title) cell.title = text;
      });
    }
    return map;
  }

  function createPanel() {
    panel = document.createElement("section");
    panel.id = `${APP_ID}-panel`;
    panel.dataset.version = APP_VERSION;
    panel.innerHTML = `
      <header class="beams-head">
        <div class="beams-brand">
          <div class="beams-title">
            <h1>BetterEAMS</h1>
            <span class="beams-head-sep" aria-hidden="true">/</span>
            <span class="beams-head-sub" data-role="summary">正在读取课程...</span>
          </div>
          <span class="beams-version-tag">v${escapeHtml(APP_VERSION)}</span>
        </div>
        <div class="beams-page-meta" data-role="pageMeta" hidden></div>
        <button type="button" class="beams-mini beams-theme-btn" data-action="cycleTheme" title="切换浅色 / 深色 / 跟随系统"></button>
        <button type="button" class="beams-mini" data-action="refresh" title="重新扫描页面数据">刷新</button>
      </header>
      <div class="beams-body">
        <aside class="beams-left-pane" aria-label="本周课表与工作区">
          <div class="beams-timetable" data-role="timetable"></div>
          <div class="beams-sandbox-summary" data-role="sandbox"></div>
        </aside>
        <main class="beams-right-pane" aria-label="课程筛选与目录">
          <div class="beams-right-toolbar">
            <div class="beams-search-row">
              <div class="beams-search-box">
                <input data-control="query" type="search" placeholder="搜课程名、课号、教师、拼音或首字母..." autocomplete="off" aria-label="搜索课程">
              </div>
              <label class="beams-sort-inline">
                <span>排序</span>
                <select data-control="sort" aria-label="排序方式">
                  <option value="relevance">相关度</option>
                  <option value="cbScore">评课分高</option>
                  <option value="cbGrading">给分优先</option>
                  <option value="available">余量多</option>
                  <option value="name">课程名</option>
                  <option value="credit">学分</option>
                </select>
              </label>
              <button type="button" class="beams-filter-toggle-btn" data-action="toggleFilters" aria-expanded="${state.filtersOpen ? "true" : "false"}">
                筛选<span class="beams-filter-count" data-role="filterCount" hidden>0</span>
              </button>
              <button type="button" class="beams-clear-btn" data-action="clear" hidden>重置</button>
            </div>
            <div class="beams-toggles" role="group" aria-label="快捷筛选">
              <label class="beams-toggle-pill"><input data-control="onlyFavorites" type="checkbox">只看收藏</label>
              <label class="beams-toggle-pill"><input data-quick="onlyAvailable" type="checkbox">只看有余量</label>
              <label class="beams-toggle-pill"><input data-control="hideConflict" type="checkbox">隐藏冲突</label>
              <label class="beams-toggle-pill"><input data-control="onlyPlanGaps" type="checkbox">方案缺口</label>
            </div>
            <div class="beams-active-filters" data-role="activeFilters" hidden></div>
            <div class="beams-controls-drawer" data-role="filterDrawer" ${state.filtersOpen ? "" : "hidden"}>
              <div class="beams-controls">
                ${selectHtml("type", "课程类别")}
                ${selectHtml("dept", "开课院系")}
                ${selectHtml("credit", "学分")}
                ${selectHtml("day", "星期")}
                ${selectHtml("period", "节次")}
                ${selectHtml("gradeRecord", "评分方式")}
                <label class="beams-field">
                  <span>选课状态</span>
                  <select data-control="status">
                    <option value="all">全部</option>
                    <option value="elected">已选</option>
                    <option value="electable">可选</option>
                    <option value="preElect">预选</option>
                  </select>
                </label>
                <label class="beams-field">
                  <span>余量状态</span>
                  <select data-control="availability">
                    <option value="all">全部</option>
                    <option value="available">有余量</option>
                    <option value="full">已满/超员</option>
                    <option value="unknown">未知</option>
                  </select>
                </label>
                <label class="beams-field">
                  <span>CourseBench</span>
                  <select data-control="coursebench">
                    <option value="all">全部</option>
                    <option value="rated">已有评价</option>
                    <option value="high">高分 (&ge;4.0)</option>
                    <option value="goodGrading">给分好 (&ge;4.0)</option>
                  </select>
                </label>
              </div>
              <div class="beams-ignored-plan-bar" data-role="ignoredPlanBar" hidden></div>
            </div>
          </div>
          <div class="beams-empty" data-role="empty" hidden></div>
          <div class="beams-list" data-role="list"></div>
          <button type="button" class="beams-back-top" data-action="scrollTop" hidden>↑ 回到顶部</button>
        </main>
      </div>
    `;

    document.body.insertBefore(panel, document.body.firstElementChild);
    hideLegacyCourseLists();
    controls = Object.fromEntries([...panel.querySelectorAll("[data-control]")].map((node) => [node.dataset.control, node]));
    applyTheme(state.theme);
    applyStateToControls();
    bindPanelEvents();
    hideLegacyPageChrome();
  }

  function selectHtml(name, label) {
    return `
      <label class="beams-field">
        <span>${escapeHtml(label)}</span>
        <select data-control="${name}">
          <option value="">全部</option>
        </select>
      </label>
    `;
  }

  function bindPanelEvents() {
    panel.addEventListener("input", (event) => {
      const control = event.target.closest("[data-control]");
      if (!control) return;
      updateStateFromControl(control);
      scheduleRender();
    });

    panel.addEventListener("change", (event) => {
      if (event.target.matches('[data-action="switchPlan"]')) {
        switchActivePlan(event.target.value);
        return;
      }
      if (event.target.matches('[data-quick="onlyAvailable"]')) {
        state.availability = event.target.checked ? "available" : "all";
        applyStateToControls();
        render();
        return;
      }
      const control = event.target.closest("[data-control]");
      if (!control) return;
      updateStateFromControl(control);
      scheduleRender();
    });

    panel.addEventListener("mouseover", handleLessonPreviewEnter);
    panel.addEventListener("mouseout", handleLessonPreviewLeave);
    panel.addEventListener("focusin", handleLessonPreviewEnter);
    panel.addEventListener("focusin", handleTimetableBlockFocusIn);
    panel.addEventListener("focusout", handleLessonPreviewLeave);
    panel.addEventListener("mousemove", handleTimetableBlockHoverMove);
    panel.addEventListener("mouseleave", () => clearLessonPreview());
    panel.addEventListener("mouseleave", clearHoveredTimetableBlock);

    const listEl = panel.querySelector('[data-role="list"]');
    const syncBackTop = () => {
      const btn = panel?.querySelector('[data-action="scrollTop"]');
      if (!btn) return;
      const top = Math.max(listEl?.scrollTop || 0, window.scrollY || 0);
      btn.hidden = top < 140;
    };
    listEl?.addEventListener("scroll", syncBackTop, { passive: true });
    window.addEventListener("scroll", syncBackTop, { passive: true });

    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        let handled = false;
        if (rosterOpen) {
          rosterOpen = false;
          renderSandboxSummary(panel?.querySelector('[data-role="sandbox"]'));
          handled = true;
        }
        if (pinnedTimetableOverflowGroups.size || pinnedTimetableBlockKey) {
          pinnedTimetableOverflowGroups.clear();
          pinnedTimetableBlockKey = "";
          renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
          handled = true;
        }
        if (hoveredTimetableBlock) {
          clearHoveredTimetableBlock();
          handled = true;
        }
        if (handled) event.stopPropagation();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        const block = event.target.closest(".beams-time-course[data-popover-key]");
        if (block && !event.target.closest("[data-action]")) {
          event.preventDefault();
          togglePinnedTimetableBlock(block);
        }
      }
    });

    panel.addEventListener("click", (event) => {
      if (rosterOpen && !event.target.closest('[data-role="sandbox"]')) {
        rosterOpen = false;
        renderSandboxSummary(panel?.querySelector('[data-role="sandbox"]'));
      }

      const block = event.target.closest(".beams-time-course[data-popover-key]");
      if (block && !event.target.closest("[data-action]") && !event.target.closest(".beams-timetable-popover")) {
        event.preventDefault();
        event.stopPropagation();
        togglePinnedTimetableBlock(block);
        return;
      }

      const button = event.target.closest("[data-action]");
      if (!button) {
        if ((pinnedTimetableOverflowGroups.size || pinnedTimetableBlockKey) && !event.target.closest(".beams-time-group") && !event.target.closest(".beams-timetable-popover")) {
          pinnedTimetableOverflowGroups.clear();
          pinnedTimetableBlockKey = "";
          renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const action = button.dataset.action;
      const id = button.closest("[data-lesson-id]")?.dataset.lessonId || button.dataset.lessonId;

      if (action === "cycleTheme") {
        cycleTheme();
      }
      if (action === "togglePrivacy") {
        state.privacyMode = !state.privacyMode;
        saveState();
        renderPageMeta(panel?.querySelector('[data-role="pageMeta"]'));
        toast(state.privacyMode ? "已开启隐私脱敏，姓名与学号已隐藏" : "已显示个人学籍信息");
      }
      if (action === "refresh") {
        curriculumPlanLoaded = false;
        curriculumPlanError = "";
        refreshLessons();
        ensureCourseBenchLoaded(true);
      }
      if (action === "pickSlot") {
        pinnedTimetableBlockKey = "";
        pinnedTimetableOverflowGroups.clear();
        toggleTimetableSlotFilter(button.dataset.day, button.dataset.period);
      }
      if (action === "closeTimetablePopover") {
        pinnedTimetableBlockKey = "";
        pinnedTimetableOverflowGroups.clear();
        hideFloatingTimetablePopover();
        renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
      }
      if (action === "toggleWeekends") {
        state.showEmptyWeekends = !state.showEmptyWeekends;
        saveState();
        renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
      }
      if (action === "toggleFilters") {
        state.filtersOpen = !state.filtersOpen;
        saveState();
        syncWorkspaceToolStates();
      }
      if (action === "removeFilter") {
        removeSingleFilter(button.dataset.filterKey);
      }
      if (action === "ignorePlanGroup") {
        ignorePlanGroupCategory(button.dataset.planGroup);
      }
      if (action === "unignorePlanGroup") {
        unignorePlanGroupCategory(button.dataset.planGroup);
      }
      if (action === "clearIgnoredPlanGroups") {
        state.ignoredPlanGroups = [];
        render();
      }
      if (action === "toggleRoster") {
        rosterOpen = !rosterOpen;
        renderSandboxSummary(panel?.querySelector('[data-role="sandbox"]'));
      }
      if (action === "newPlan") createNewPlan();
      if (action === "renamePlan") renameCurrentPlan();
      if (action === "deletePlan") deleteCurrentPlan();
      if (action === "toggleStagedTimetable") toggleStagedTimetableVisibility();
      if (action === "clear") clearFilters();
      if (action === "clearPlan") clearActivePlan();
      if (action === "applyPlan") applyActivePlanToEams();
      if (action === "scrollTop") {
        if (listEl && listEl.scrollTop > 0) {
          listEl.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
      if (action === "favorite" && id) toggleFavorite(id);
      if (action === "planToggle" && id) {
        pinnedTimetableBlockKey = "";
        toggleLessonInActivePlan(id);
      }
      if (action === "openCourseBench" && id) openCourseBenchForLesson(id);
      if (action === "locate" && id) locateOriginalRow(id);
      if (action === "toggleOverflowGroup") togglePinnedTimetableOverflow(button.dataset.groupId, button);
      if (action === "focusLesson" && id) {
        rosterOpen = false;
        pinnedTimetableBlockKey = "";
        if (pinnedTimetableOverflowGroups.size) {
          pinnedTimetableOverflowGroups.clear();
        }
        renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
        focusLessonCard(id);
      }
      if (action === "origin" && id) {
        pinnedTimetableBlockKey = "";
        triggerOriginalAction(id, button.dataset.originIndex, button.dataset.originKind);
      }
    });
  }

  function ignorePlanGroupCategory(category) {
    const clean = asText(category);
    if (!clean) return;
    state.ignoredPlanGroups = uniqueValues([...(state.ignoredPlanGroups || []), clean]);
    toast(`已隐藏「${clean}」缺口提示，可在筛选抽屉恢复。`);
    render();
  }

  function unignorePlanGroupCategory(category) {
    const clean = asText(category);
    state.ignoredPlanGroups = (state.ignoredPlanGroups || []).filter((item) => item !== clean);
    render();
  }

  function openCourseBenchForLesson(id) {
    const item = lessonById(id);
    if (!item) return;
    if (item.courseBenchRating?.id) {
      window.open(`${COURSEBENCH_ORIGIN}/course/${item.courseBenchRating.id}`, "_blank", "noopener,noreferrer");
      return;
    }
    const rawCode = asText(item.code || item.no || "").replace(/\.\d+$/, "");
    const searchTerm = rawCode || asText(item.name);
    if (searchTerm && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(searchTerm).catch(() => {});
    }
    window.open(COURSEBENCH_ORIGIN, "_blank", "noopener,noreferrer");
    toast(searchTerm ? `已复制「${searchTerm}」并打开 CourseBench，可直接粘贴搜索` : "已打开 CourseBench 评课平台");
  }

  function removeSingleFilter(key) {
    if (key === "slot") {
      state.day = "";
      state.period = "";
    } else if (key === "status" || key === "availability" || key === "coursebench") {
      state[key] = "all";
    } else if (key === "onlyFavorites" || key === "hideConflict" || key === "onlyPlanGaps") {
      state[key] = false;
    } else if (Object.prototype.hasOwnProperty.call(state, key)) {
      state[key] = "";
    }
    applyStateToControls();
    render();
  }

  function handleLessonPreviewEnter(event) {
    const card = event.target.closest?.(".beams-card[data-lesson-id]");
    if (!card || !panel?.contains(card)) return;
    if (event.type === "mouseover" && card.contains(event.relatedTarget)) return;
    setLessonPreview(card.dataset.lessonId);
  }

  function handleLessonPreviewLeave(event) {
    const card = event.target.closest?.(".beams-card[data-lesson-id]");
    if (!card || !panel?.contains(card)) return;
    if (card.contains(event.relatedTarget)) return;
    clearLessonPreview(card.dataset.lessonId);
  }

  function togglePinnedTimetableBlock(block) {
    const key = block?.dataset.popoverKey || "";
    if (!key) return;
    pinnedTimetableOverflowGroups.clear();
    if (pinnedTimetableBlockKey === key) {
      pinnedTimetableBlockKey = "";
      hideFloatingTimetablePopover();
    } else {
      pinnedTimetableBlockKey = key;
      const html = timetablePopoverContentMap.get(key);
      if (html) showFloatingTimetablePopover(block, html, true);
    }
    panel?.querySelectorAll(".beams-time-course.is-pinned-block").forEach((node) => {
      node.classList.toggle("is-pinned-block", node.dataset.popoverKey === pinnedTimetableBlockKey);
    });
  }

  function handleTimetableBlockHoverMove(event) {
    if (event.target.closest?.(".beams-timetable-popover")) return;
    if (pinnedTimetableBlockKey) return;
    const overflowBtn = event.target.closest?.(".beams-time-overflow-toggle");
    if (overflowBtn) {
      showTimetableOverflowPopover(overflowBtn.dataset.groupId, overflowBtn);
      return;
    }
    const block = event.target.closest?.(".beams-time-course[data-lesson-id]");
    if (!block || !panel?.contains(block) || block.classList.contains("is-preview")) {
      if (!pinnedTimetableOverflowGroups.size) clearHoveredTimetableBlock();
      return;
    }
    setHoveredTimetableBlock(block);
  }

  function handleTimetableBlockFocusIn(event) {
    if (pinnedTimetableBlockKey) return;
    const block = event.target.closest?.(".beams-time-course[data-lesson-id]");
    if (block && panel?.contains(block) && !block.classList.contains("is-preview")) {
      setHoveredTimetableBlock(block);
    }
  }

  function setHoveredTimetableBlock(block) {
    if (!block || hoveredTimetableBlock === block) return;
    clearHoveredTimetableBlock();
    hoveredTimetableBlock = block;
    hoveredTimetableBlock.classList.add("is-hovered-direct");
    if (!pinnedTimetableOverflowGroups.size && !pinnedTimetableBlockKey) {
      const popKey = block.dataset.popoverKey || "";
      const html = popKey ? timetablePopoverContentMap.get(popKey) : "";
      if (html) showFloatingTimetablePopover(block, html, false);
    }
  }

  function clearHoveredTimetableBlock() {
    if (hoveredTimetableBlock) {
      hoveredTimetableBlock.classList.remove("is-hovered-direct");
      hoveredTimetableBlock = null;
    }
    if (!pinnedTimetableOverflowGroups.size && !pinnedTimetableBlockKey) hideFloatingTimetablePopover();
  }

  function setLessonPreview(id) {
    const item = lessonById(id);
    const nextId = canPreviewLessonOnTimetable(item) ? item.id : "";
    if (previewLessonId === nextId) return;
    previewLessonId = nextId;
    syncPreviewSourceCards();
    renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
  }

  function clearLessonPreview(id = "") {
    if (id && previewLessonId && previewLessonId !== id) return;
    if (!previewLessonId) return;
    previewLessonId = "";
    syncPreviewSourceCards();
    renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
  }

  function syncPreviewSourceCards() {
    if (!panel) return;
    for (const card of panel.querySelectorAll(".beams-card.is-preview-source")) {
      if (card.dataset.lessonId !== previewLessonId) card.classList.remove("is-preview-source");
    }
    if (previewLessonId) {
      panel.querySelector(`.beams-card[data-lesson-id="${cssEscape(previewLessonId)}"]`)?.classList.add("is-preview-source");
    }
  }

  function lessonById(id) {
    return lessons.find((item) => item.id === id) || null;
  }

  function canPreviewLessonOnTimetable(item) {
    return Boolean(item &&
      !isAppliedLesson(item) &&
      !activePlanLessonIds().has(item.id) &&
      Array.isArray(item.arrangeInfo) &&
      item.arrangeInfo.length);
  }

  function selectedTimetableSlot() {
    const day = DAYS.includes(state.day) ? state.day : "";
    const period = clampPeriodUnit(Number(state.period));
    return day && period ? { day, period } : null;
  }

  function toggleTimetableSlotFilter(day, period) {
    const nextDay = DAYS.includes(asText(day)) ? asText(day) : "";
    const nextPeriod = clampPeriodUnit(Number(period));
    if (!nextDay || !nextPeriod) return;

    if (state.day === nextDay && Number(state.period) === nextPeriod) {
      state.day = "";
      state.period = "";
    } else {
      state.day = nextDay;
      state.period = `${nextPeriod}`;
    }

    applyStateToControls();
    render();
    panel?.querySelector('[data-role="list"]')?.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleTimetableSlotFilterFromBlock(block, event) {
    const dayIndex = Number(block.dataset.day);
    const day = DAYS[dayIndex] || "";
    const startUnit = clampPeriodUnit(Number(block.dataset.startUnit));
    const endUnit = clampPeriodUnit(Number(block.dataset.endUnit));
    if (!day || !startUnit || !endUnit || endUnit < startUnit) return false;

    const rect = block.getBoundingClientRect();
    const ratio = rect.height > 0 ?
      Math.min(0.999, Math.max(0, (event.clientY - rect.top) / rect.height)) :
      0;
    const span = Math.max(1, endUnit - startUnit + 1);
    const period = Math.min(endUnit, startUnit + Math.floor(ratio * span));
    toggleTimetableSlotFilter(day, period);
    return true;
  }

  function toggleStagedTimetableVisibility() {
    state.showStagedOnTimetable = !state.showStagedOnTimetable;
    saveState();
    renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
    syncWorkspaceToolStates();
  }

  function applyStateToControls() {
    for (const [name, control] of Object.entries(controls)) {
      if (control.type === "checkbox") {
        control.checked = Boolean(state[name]);
        control.closest(".beams-toggle-pill")?.classList.toggle("is-checked", Boolean(state[name]));
      } else {
        control.value = state[name] ?? "";
      }
    }
  }

  function updateStateFromControl(control) {
    const name = control.dataset.control;
    state[name] = control.type === "checkbox" ? control.checked : control.value;
    if (control.type === "checkbox") {
      control.closest(".beams-toggle-pill")?.classList.toggle("is-checked", Boolean(state[name]));
    }
    saveState();
  }

  function updateFilterOptions() {
    fillSelect("type", uniqueValues(lessons.map((item) => item.category)));
    fillSelect("dept", uniqueValues(lessons.map((item) => item.dept)));
    fillSelect("credit", uniqueValues(lessons.map((item) => item.credits).filter((value) => value > 0).map((value) => `${value}`), numericCompare));
    fillSelect("day", DAYS.slice(1));
    fillSelect("period", [...Array(PERIOD_COUNT)].map((_, index) => `${index + 1}`));
    fillSelect("gradeRecord", uniqueValues(lessons.map((item) => item.gradeRecord)));
    applyStateToControls();
  }

  function fillSelect(name, values) {
    const select = controls[name];
    if (!select) return;
    const current = state[name] || "";
    const first = select.querySelector("option")?.outerHTML || '<option value="">全部</option>';
    select.innerHTML = first + values.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("");
    select.value = values.includes(current) ? current : "";
    state[name] = select.value;
  }

  function activeFilterChips() {
    const chips = [];
    if (state.query) chips.push({ key: "query", label: `搜索: ${state.query}` });
    if (state.type) chips.push({ key: "type", label: `类别: ${state.type}` });
    if (state.dept) chips.push({ key: "dept", label: `院系: ${state.dept}` });
    if (state.credit) chips.push({ key: "credit", label: `${state.credit} 学分` });
    if (state.day && state.period) chips.push({ key: "slot", label: `${state.day} 第${state.period}节` });
    else if (state.day) chips.push({ key: "day", label: state.day });
    else if (state.period) chips.push({ key: "period", label: `第${state.period}节` });
    if (state.gradeRecord) chips.push({ key: "gradeRecord", label: state.gradeRecord });
    if (state.status !== "all") chips.push({ key: "status", label: `状态: ${selectedOptionLabel("status")}` });
    if (state.availability !== "all") chips.push({ key: "availability", label: `余量: ${selectedOptionLabel("availability")}` });
    if (state.coursebench && state.coursebench !== "all") chips.push({ key: "coursebench", label: `评课: ${selectedOptionLabel("coursebench")}` });
    if (state.onlyFavorites) chips.push({ key: "onlyFavorites", label: "只看收藏" });
    if (state.hideConflict) chips.push({ key: "hideConflict", label: "隐藏冲突" });
    if (state.onlyPlanGaps) chips.push({ key: "onlyPlanGaps", label: "方案缺口" });
    return chips;
  }

  function render() {
    clearLessonPreview();
    saveState();
    const listNode = panel.querySelector('[data-role="list"]');
    const summaryNode = panel.querySelector('[data-role="summary"]');
    const emptyNode = panel.querySelector('[data-role="empty"]');
    const sandboxNode = panel.querySelector('[data-role="sandbox"]');
    const timetableNode = panel.querySelector('[data-role="timetable"]');
    const pageMetaNode = panel.querySelector('[data-role="pageMeta"]');
    const filtered = filteredLessons();

    syncWorkspaceToolStates();
    summaryNode.textContent = summaryText(filtered.length, lessons.length);
    renderPageMeta(pageMetaNode);
    renderSandboxSummary(sandboxNode);
    renderPlanTimetable(timetableNode);
    emptyNode.hidden = filtered.length > 0;
    emptyNode.textContent = lessons.length ? "没有符合当前筛选条件的课程。" : "当前页面还没有检测到课程数据。请进入 EAMS 选课/课程搜索页面后点刷新。";
    listNode.innerHTML = filtered.slice(0, 300).map(cardHtml).join("");

    if (filtered.length > 300) {
      listNode.insertAdjacentHTML("beforeend", `<div class="beams-limit">当前匹配 ${filtered.length} 门，已显示前 300 条，可继续筛选缩小范围。</div>`);
    }
    markOriginalRows(filtered);
    hideLegacyCourseLists();
    hideLegacyPageChrome();
    updateDebugState();
  }

  function syncWorkspaceToolStates() {
    if (!panel) return;
    const chips = activeFilterChips();
    const drawerKeys = ["type", "dept", "credit", "day", "period", "gradeRecord", "status", "availability", "coursebench"];
    const drawerActiveCount = drawerKeys.filter((k) => (k === "status" || k === "availability" || k === "coursebench" ? state[k] && state[k] !== "all" : Boolean(state[k]))).length;

    const toggleBtn = panel.querySelector('[data-action="toggleFilters"]');
    const drawerEl = panel.querySelector('[data-role="filterDrawer"]');
    const countEl = panel.querySelector('[data-role="filterCount"]');
    const clearBtn = panel.querySelector('[data-action="clear"]');
    const activeFiltersEl = panel.querySelector('[data-role="activeFilters"]');
    const ignoredBarEl = panel.querySelector('[data-role="ignoredPlanBar"]');

    if (drawerEl) drawerEl.hidden = !state.filtersOpen;
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", state.filtersOpen ? "true" : "false");
      toggleBtn.classList.toggle("is-active", Boolean(state.filtersOpen || drawerActiveCount > 0));
    }
    if (countEl) {
      countEl.hidden = drawerActiveCount === 0;
      countEl.textContent = String(drawerActiveCount);
    }
    if (clearBtn) clearBtn.hidden = chips.length === 0;
    if (activeFiltersEl) {
      activeFiltersEl.hidden = chips.length === 0;
      activeFiltersEl.innerHTML = chips.map((chip) => `
        <button type="button" class="beams-filter-chip" data-action="removeFilter" data-filter-key="${escapeHtml(chip.key)}" title="点击移除此筛选">
          <span>${escapeHtml(chip.label)}</span>
          <span class="beams-chip-x" aria-hidden="true">×</span>
        </button>
      `).join("");
    }
    if (ignoredBarEl) {
      const ignored = Array.isArray(state.ignoredPlanGroups) ? state.ignoredPlanGroups : [];
      ignoredBarEl.hidden = ignored.length === 0;
      ignoredBarEl.innerHTML = ignored.length ? `
        <span>已隐藏方向缺口：</span>
        ${ignored.map((group) => `
          <button type="button" class="beams-ignored-chip" data-action="unignorePlanGroup" data-plan-group="${escapeHtml(group)}" title="恢复显示「${escapeHtml(group)}」缺口">
            ${escapeHtml(group)} <span aria-hidden="true">×</span>
          </button>
        `).join("")}
        ${ignored.length > 1 ? '<button type="button" class="beams-ignored-reset" data-action="clearIgnoredPlanGroups">全部恢复</button>' : ""}
      ` : "";
    }
    const quickAvail = panel.querySelector('[data-quick="onlyAvailable"]');
    if (quickAvail) {
      quickAvail.checked = state.availability === "available";
      quickAvail.closest(".beams-toggle-pill")?.classList.toggle("is-checked", quickAvail.checked);
    }
    for (const control of Object.values(controls)) {
      if (control?.type === "checkbox") {
        control.closest(".beams-toggle-pill")?.classList.toggle("is-checked", Boolean(control.checked));
      }
    }

    const stagedBtn = panel.querySelector('[data-action="toggleStagedTimetable"]');
    if (stagedBtn) {
      const visible = Boolean(state.showStagedOnTimetable);
      stagedBtn.textContent = visible ? "隐藏暂存" : "叠加暂存";
      stagedBtn.classList.toggle("is-staged-visibility-active", visible);
      stagedBtn.title = visible ? "暂存课程正在课表里分栏显示" : "把暂存课程加入课表的分栏视图";
    }
  }

  function summaryText(filteredCount, totalCount) {
    return `${filteredCount} / ${totalCount} 门课程`;
  }

  function activeFilterLabels() {
    return activeFilterChips().map((chip) => chip.label);
  }

  function selectedOptionLabel(name) {
    const control = controls[name];
    return control?.selectedOptions?.[0]?.textContent?.trim() || state[name] || "";
  }

  function renderPageMeta(node) {
    if (!node) return;
    const studentMap = new Map((pageMeta.student || []).filter((s) => s.key && s.value).map((s) => [s.key, s.value]));
    const studentId = studentMap.get("学号") || "";
    const studentName = studentMap.get("姓名") || "";
    const grade = studentMap.get("年级") || "";
    const major = studentMap.get("专业") || studentMap.get("院系") || "";
    const studentBrief = [studentName, studentId, grade ? `${grade}级` : "", major].filter(Boolean).join(" · ");
    const studentTooltip = (pageMeta.student || []).map((s) => `${s.key}: ${s.value}`).join(" | ");

    const parts = [];
    if (studentBrief) {
      if (state.privacyMode) {
        parts.push(`<button type="button" class="beams-meta-student is-masked" data-action="togglePrivacy" title="点击恢复显示个人学籍信息" aria-pressed="true">隐私保护 · 学籍信息已隐藏</button>`);
      } else {
        parts.push(`<button type="button" class="beams-meta-student" data-action="togglePrivacy" title="${escapeHtml(`${studentTooltip}（点击可隐藏，方便截图）`)}" aria-pressed="false">${escapeHtml(studentBrief)}</button>`);
      }
    }

    if (pageMeta.credit) {
      const creditRaw = asText(pageMeta.credit);
      const maxMatch = creditRaw.match(/(\d+(?:\.\d+)?)\s*(?:[·/]|\s)*已选\s*(\d+(?:\.\d+)?)/);
      let meterHtml = `<b>学分</b> <span class="beams-mono">${escapeHtml(creditRaw)}</span>`;
      if (maxMatch) {
        const limit = Number(maxMatch[1]);
        const current = Number(maxMatch[2]);
        const pct = limit > 0 ? Math.min(100, Math.round((current / limit) * 100)) : 0;
        const over = limit > 0 && current > limit;
        meterHtml = `
          <span class="beams-credit-text"><b>学分</b> <span class="beams-mono">${escapeHtml(formatPlainNumber(current))}/${escapeHtml(formatPlainNumber(limit))}</span></span>
          <span class="beams-credit-bar" aria-hidden="true"><i style="width:${pct}%" class="${over ? "is-over" : ""}"></i></span>
        `;
      }
      parts.push(`<span class="beams-meta-credit">${meterHtml}</span>`);
    }

    if (pageMeta.profile) {
      const profileText = escapeHtml(pageMeta.profile);
      parts.push(pageMeta.profileUrl ?
        `<a class="beams-meta-link" href="${escapeHtml(pageMeta.profileUrl)}" target="_blank" rel="noopener noreferrer">${profileText} ↗</a>` :
        `<span class="beams-meta-profile">${profileText}</span>`);
    }

    node.hidden = !parts.length;
    node.innerHTML = parts.join("");
  }

  function renderSandboxSummary(node) {
    if (!node) return;
    const plan = activePlan();
    if (!plan) {
      node.innerHTML = "";
      node.hidden = true;
      return;
    }
    const planLessons = lessonsInPlan(plan);
    const appliedLessons = planLessons.filter(isAppliedLesson);
    const stagedLessons = planLessons.filter((item) => !isAppliedLesson(item));
    const conflicts = planConflicts(planLessons);
    const stagedCredits = stagedLessons.reduce((sum, item) => sum + (item.credits || 0), 0);
    const appliedCredits = appliedLessons.reduce((sum, item) => sum + (item.credits || 0), 0);
    const previewNames = (items, emptyText) => items.length ?
      items.slice(0, 5).map((item) => `${item.no || item.code} ${item.name}`).join("；") + (items.length > 5 ? `；等 ${items.length} 门` : "") :
      emptyText;

    if (!planLessons.length) rosterOpen = false;
    const showStagedToggle = stagedLessons.length > 0 || !state.showStagedOnTimetable;
    const conflictText = conflicts.length ?
      `<span class="beams-sandbox-conflict-count" title="${escapeHtml(conflicts.slice(0, 6).map((p) => p.map((i) => `${i.no || i.code} ${i.name}`).join(" ↔ ")).join("；"))}">${conflicts.length} 处冲突</span>` :
      `<span class="beams-sandbox-ok">无冲突</span>`;

    const drawerHtml = rosterOpen && planLessons.length ? `
      <div class="beams-plan-roster-drawer" data-role="rosterDrawer" role="region" aria-label="工作区课程清单">
        <div class="beams-roster-drawer-head">
          <strong>工作区课程 (${planLessons.length})</strong>
          <span>已选 ${appliedLessons.length} 门 · 暂存 ${stagedLessons.length} 门</span>
          <button type="button" class="beams-roster-close" data-action="toggleRoster" aria-label="收起课程清单">×</button>
        </div>
        ${conflicts.length ? `
          <div class="beams-sandbox-conflicts">
            <strong>时间冲突 (${conflicts.length})</strong>
            <ul>${conflicts.slice(0, 8).map((pair) => `<li>${escapeHtml(pair.map((item) => `${item.no || item.code} ${item.name}`).join(" ↔ "))}</li>`).join("")}</ul>
          </div>
        ` : ""}
        <ul class="beams-plan-roster-list">${planLessons.map((item) => `
          <li data-lesson-id="${escapeHtml(item.id)}">
            <span class="beams-roster-dot ${isAppliedLesson(item) ? "is-applied" : "is-staged"}" title="${isAppliedLesson(item) ? "已选" : "暂存"}"></span>
            <button type="button" class="beams-roster-jump" data-action="focusLesson" data-lesson-id="${escapeHtml(item.id)}" title="定位到右侧课程列表">
              <span class="beams-mono">${escapeHtml(item.no || item.code || "")}</span>
              <strong>${escapeHtml(item.name || "未命名课程")}</strong>
            </button>
            ${item.credits ? `<em>${escapeHtml(formatPlainNumber(item.credits))}学分</em>` : ""}
            ${isAppliedLesson(item) ?
              `<button type="button" class="beams-roster-action is-drop" data-action="origin" data-origin-kind="drop" title="通过 EAMS 退课">退课</button>` :
              `<button type="button" class="beams-roster-action" data-action="planToggle" title="从工作区暂存移除">移除</button>`}
          </li>
        `).join("")}</ul>
      </div>
    ` : "";

    const canDeletePlan = planStore.plans.length > 1;
    const planOptionsHtml = planStore.plans.map((entry) => `
      <option value="${escapeHtml(entry.id)}" ${entry.id === plan.id ? "selected" : ""}>${escapeHtml(entry.name)}</option>
    `).join("");

    node.hidden = false;
    node.innerHTML = `
      ${drawerHtml}
      <div class="beams-sandbox-bar">
        <div class="beams-sandbox-left">
          <div class="beams-plan-switcher" title="切换或管理本地备选选课方案（已选课程全局同步）">
            <select class="beams-plan-select" data-action="switchPlan" aria-label="选择选课方案">${planOptionsHtml}</select>
            <button type="button" class="beams-plan-icon-btn" data-action="newPlan" title="新建备选方案" aria-label="新建备选方案">+</button>
            <button type="button" class="beams-plan-icon-btn" data-action="renamePlan" title="重命名当前方案" aria-label="重命名当前方案">改名</button>
            ${canDeletePlan ? '<button type="button" class="beams-plan-icon-btn is-danger-subtle" data-action="deletePlan" title="删除当前备选方案" aria-label="删除当前备选方案">删</button>' : ""}
          </div>
          <div class="beams-sandbox-metrics">
            <span class="beams-sandbox-stat" title="${escapeHtml(previewNames(appliedLessons, "暂无"))}">
              已选 <b class="beams-mono">${appliedLessons.length}</b> <span class="beams-muted-num">(${formatPlainNumber(appliedCredits)}分)</span>
            </span>
            ${stagedLessons.length ? `
              <span class="beams-sandbox-stat is-staged" title="${escapeHtml(previewNames(stagedLessons, "暂无"))}">
                暂存 <b class="beams-mono">${stagedLessons.length}</b> <span class="beams-muted-num">(${formatPlainNumber(stagedCredits)}分)</span>
              </span>
            ` : `<span class="beams-sandbox-stat is-muted">暂存 <b class="beams-mono">0</b></span>`}
            ${conflictText}
          </div>
        </div>
        <div class="beams-sandbox-actions">
          ${planLessons.length ? `
            <button type="button" class="beams-roster-toggle ${rosterOpen ? "is-open" : ""}" data-action="toggleRoster" aria-expanded="${rosterOpen ? "true" : "false"}">
              清单 (${planLessons.length})
            </button>
          ` : ""}
          ${showStagedToggle ? `
            <button type="button" class="beams-staged-vis-btn ${state.showStagedOnTimetable ? "is-staged-visibility-active" : ""}" data-action="toggleStagedTimetable">${state.showStagedOnTimetable ? "隐藏暂存" : "叠加暂存"}</button>
          ` : ""}
          <button type="button" data-action="clearPlan" ${stagedLessons.length ? "" : "disabled"} title="${stagedLessons.length ? "清空当前方案暂存课程" : "当前方案暂无暂存课程"}">清空</button>
          <button type="button" class="beams-apply-plan" data-action="applyPlan" ${stagedLessons.length ? "" : "disabled"} title="${stagedLessons.length ? "按当前方案暂存课程提交到 EAMS" : "先将候选课程加入暂存后再提交"}">按方案选课</button>
        </div>
      </div>
    `;
  }

  function isAppliedLesson(item) {
    return Boolean(item?.elected || item?.preElect);
  }

  function renderPlanTimetable(node) {
    if (!node) return;
    clearHoveredTimetableBlock();
    timetablePopoverContentMap = new Map();
    const plan = activePlan();
    if (!plan) {
      node.hidden = true;
      node.innerHTML = "";
      return;
    }
    const planLessons = lessonsInPlan(plan);
    const appliedLessons = planLessons.filter(isAppliedLesson);
    const stagedLessons = planLessons.filter((item) => !isAppliedLesson(item));
    const appliedScheduled = appliedLessons.filter((item) => Array.isArray(item.arrangeInfo) && item.arrangeInfo.length);
    const stagedScheduled = stagedLessons.filter((item) => Array.isArray(item.arrangeInfo) && item.arrangeInfo.length);
    const appliedUnscheduled = appliedLessons.filter((item) => !Array.isArray(item.arrangeInfo) || !item.arrangeInfo.length);
    const stagedUnscheduled = stagedLessons.filter((item) => !Array.isArray(item.arrangeInfo) || !item.arrangeInfo.length);
    const showStaged = Boolean(state.showStagedOnTimetable);
    const visibleUnscheduled = showStaged ? [...appliedUnscheduled, ...stagedUnscheduled] : appliedUnscheduled;
    const previewLesson = lessonById(previewLessonId);
    const previewBlocks = canPreviewLessonOnTimetable(previewLesson) ?
      timetablePreviewBlocks(previewLesson) :
      [];
    if (!planLessons.length && !previewBlocks.length) {
      node.hidden = false;
      node.innerHTML = `
        <div class="beams-timetable-head">
          <div class="beams-timetable-head-row">
            <strong>本周课表</strong>
            <span class="beams-timetable-sub">工作区暂无课程，右侧卡片可加入暂存或悬停预览时间。</span>
          </div>
        </div>
      `;
      return;
    }

    const appliedBlocks = timetableBlocks(appliedScheduled, { kind: "applied" });
    const stagedBlocks = showStaged ?
      timetableBlocks(stagedScheduled, { kind: "staged", isOverlay: true }) :
      [];
    const allDisplayedBlocks = [...appliedBlocks, ...stagedBlocks, ...previewBlocks];
    const hasWeekendBlocks = allDisplayedBlocks.some((b) => b.day === 6 || b.day === 7);
    const showWeekends = hasWeekendBlocks || Boolean(state.showEmptyWeekends);
    const visibleDayIndices = showWeekends ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];

    const groupedLayout = layoutTimetableGroups([...appliedBlocks, ...stagedBlocks], {
      maxVisibleLanes: TIMETABLE_MAX_VISIBLE_LANES
    });
    trimPinnedTimetableOverflowGroups(groupedLayout.validGroupIds);
    const metrics = calendarMetrics();
    const periodMarks = calendarPeriodMarks(metrics);
    const lineMarks = calendarLineMarks(metrics);
    const unscheduledHtml = unscheduledTimetableHtml(visibleUnscheduled);
    const slotFilter = selectedTimetableSlot();
    const summaryParts = [`${appliedScheduled.length} 门已选`];
    if (stagedScheduled.length) summaryParts.push(showStaged ? `${stagedScheduled.length} 门暂存已叠加` : `${stagedScheduled.length} 门暂存未叠加`);
    if (visibleUnscheduled.length) summaryParts.push(`${visibleUnscheduled.length} 门未排时间`);

    let statusCaptionHtml = `<span class="beams-preview-label is-idle">悬停右侧课程预览 · 点击课表课程操作 · 点击空白格筛选时段</span>`;
    if (previewBlocks.length) {
      statusCaptionHtml = `<span class="beams-preview-label is-previewing">预览：${escapeHtml(previewLesson.name || previewLesson.no || previewLesson.code || "课程")}</span>`;
    } else if (slotFilter) {
      statusCaptionHtml = `<span class="beams-preview-label is-slot-filter">按 ${escapeHtml(slotFilter.day)} 第${escapeHtml(slotFilter.period)}节筛选中（再点空格取消）</span>`;
    }

    node.hidden = false;
    node.innerHTML = `
      <div class="beams-timetable-head">
        <div class="beams-timetable-head-row">
          <strong>${escapeHtml(plan.name || "本周课表")}</strong>
          <span class="beams-timetable-sub">${escapeHtml(summaryParts.join(" · "))}</span>
          <div class="beams-timetable-legend">
            <span class="beams-calendar-legend"><b class="is-applied"></b>已选</span>
            ${stagedScheduled.length || showStaged ? `<span class="beams-calendar-legend"><b class="is-staged-overlay"></b>暂存</span>` : ""}
            <span class="beams-calendar-legend"><b class="is-preview"></b>预览</span>
            <button type="button" class="beams-weekend-toggle ${showWeekends ? "is-active" : ""}" data-action="toggleWeekends" ${hasWeekendBlocks ? "disabled" : ""} title="${hasWeekendBlocks ? "周六或周日当前有课程安排" : (showWeekends ? "收起无课的周六周日" : "显示周六周日")}">${hasWeekendBlocks ? "含周末" : (showWeekends ? "收起周末" : "周末")}</button>
          </div>
        </div>
        <div class="beams-preview-row">
          ${statusCaptionHtml}
        </div>
      </div>
      ${unscheduledHtml}
      <div class="beams-calendar-wrap">
        <div class="beams-calendar-scroll">
          <div class="beams-calendar-head-row" style="--beams-day-cols:${visibleDayIndices.length}">
            <div class="beams-calendar-axis-head">节次</div>
            ${visibleDayIndices.map((dayIndex) => `<div class="beams-day-head">${escapeHtml(DAYS[dayIndex])}</div>`).join("")}
          </div>
          <div class="beams-calendar-body" style="--beams-calendar-height:${metrics.height}px;--beams-day-cols:${visibleDayIndices.length}">
            <div class="beams-calendar-axis">
              ${periodMarks.map((mark) => `
                <span style="top:${mark.labelTop}px"><b>${escapeHtml(String(mark.period))}</b><i>${escapeHtml(mark.clock)}</i></span>
              `).join("")}
            </div>
        ${visibleDayIndices.map((dayIndex) => {
          const day = DAYS[dayIndex];
          return `
              <div class="beams-calendar-day-column" data-day="${escapeHtml(day)}">
                ${lineMarks.map((mark) => `<i class="beams-calendar-hour-line" style="top:${mark.top}px"></i>`).join("")}
                ${groupedLayout.groups.filter((group) => group.day === dayIndex).map((group) => timetableGroupHtml(group, metrics)).join("")}
                ${previewBlocks.filter((block) => block.day === dayIndex).map((block) => timetableBlockHtml(block, metrics)).join("")}
                ${timetableCellLayerHtml(day, metrics, slotFilter)}
              </div>
          `;
        }).join("")}
          </div>
        </div>
        <div class="beams-timetable-popover" data-role="timetablePopover" hidden></div>
      </div>
    `;

    ensureTimetableResizeObserver();
    if (pinnedTimetableBlockKey && !timetablePopoverContentMap.has(pinnedTimetableBlockKey)) {
      pinnedTimetableBlockKey = "";
    }
    if (pinnedTimetableBlockKey) {
      const pinnedEl = node.querySelector(`.beams-time-course[data-popover-key="${cssEscape(pinnedTimetableBlockKey)}"]`);
      const popHtml = timetablePopoverContentMap.get(pinnedTimetableBlockKey);
      if (pinnedEl && popHtml) {
        pinnedEl.classList.add("is-pinned-block");
        showFloatingTimetablePopover(pinnedEl, popHtml, true);
      }
    } else if (pinnedTimetableOverflowGroups.size) {
      const openGroupId = [...pinnedTimetableOverflowGroups][pinnedTimetableOverflowGroups.size - 1];
      const anchor = node.querySelector(`.beams-time-overflow-toggle[data-group-id="${cssEscape(openGroupId)}"]`);
      if (anchor) showTimetableOverflowPopover(openGroupId, anchor, true);
    }
  }

  function showTimetableOverflowPopover(groupId, anchorEl, interactive = true) {
    if (!groupId || !anchorEl) return;
    const html = timetablePopoverContentMap.get(`overflow:${groupId}`);
    if (!html) return;
    showFloatingTimetablePopover(anchorEl, html, interactive);
  }

  function showFloatingTimetablePopover(anchorEl, html, interactive = false) {
    const wrap = panel?.querySelector(".beams-calendar-wrap");
    const pop = wrap?.querySelector('[data-role="timetablePopover"]');
    if (!wrap || !pop || !anchorEl) return;
    pop.innerHTML = html;
    pop.classList.toggle("is-interactive", Boolean(interactive));
    pop.hidden = false;

    const wrapRect = wrap.getBoundingClientRect();
    const anchorRect = anchorEl.getBoundingClientRect();
    const popWidth = Math.min(236, Math.max(180, wrapRect.width - 16));
    pop.style.width = `${popWidth}px`;
    const popHeight = pop.offsetHeight || 160;

    let left = anchorRect.right - wrapRect.left + 8;
    if (left + popWidth > wrapRect.width - 8) {
      left = anchorRect.left - wrapRect.left - popWidth - 8;
    }
    left = Math.max(8, Math.min(wrapRect.width - popWidth - 8, left));

    let top = anchorRect.top - wrapRect.top;
    if (top + popHeight > wrapRect.height - 8) {
      top = anchorRect.bottom - wrapRect.top - popHeight;
    }
    top = Math.max(8, Math.min(wrapRect.height - popHeight - 8, top));

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function hideFloatingTimetablePopover() {
    const pop = panel?.querySelector('[data-role="timetablePopover"]');
    if (!pop) return;
    pop.hidden = true;
    pop.classList.remove("is-interactive");
  }

  function ensureTimetableResizeObserver() {
    const scrollEl = panel?.querySelector(".beams-calendar-scroll");
    if (!scrollEl || typeof ResizeObserver !== "function") return;
    if (timetableResizeObserver) timetableResizeObserver.disconnect();
    timetableResizeObserver = new ResizeObserver(() => {
      const next = computeTimetableRowHeight(scrollEl);
      if (Math.abs(next - measuredTimetableRowHeight) >= 1) {
        measuredTimetableRowHeight = next;
        window.requestAnimationFrame(() => {
          renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
        });
      }
    });
    timetableResizeObserver.observe(scrollEl);
  }

  function computeTimetableRowHeight(scrollEl = null) {
    const stacked = window.innerWidth <= 1120;
    const minRow = 30;
    const maxRow = stacked ? 34 : 50;
    let avail = scrollEl?.clientHeight ? scrollEl.clientHeight - 28 : 0;
    if (!avail) {
      avail = stacked ? 420 : Math.max(390, (window.innerHeight || 792) - 180);
    }
    return Math.max(minRow, Math.min(maxRow, Math.floor(avail / PERIOD_COUNT)));
  }

  function timetableCellLayerHtml(day, metrics, slotFilter) {
    return `
      <div class="beams-calendar-cell-layer" aria-hidden="true">
        ${calendarPeriodMarks(metrics).map((mark) => `
          <button
            type="button"
            class="beams-calendar-hit-cell ${slotFilter?.day === day && Number(slotFilter?.period) === mark.period ? "is-selected" : ""}"
            data-action="pickSlot"
            data-day="${escapeHtml(day)}"
            data-period="${escapeHtml(mark.period)}"
            style="top:${calendarUnitTopPx(mark.period, metrics)}px;height:${metrics.rowHeight}px"
            title="${escapeHtml(`${day} 第${mark.period}节`)}"
            aria-label="${escapeHtml(`${day}第${mark.period}节`)}"
          ></button>
        `).join("")}
      </div>
    `;
  }

  function unscheduledTimetableHtml(items) {
    if (!items.length) return "";
    return `
      <div class="beams-timetable-unscheduled">
        <div class="beams-unscheduled-title">
          <strong>未排具体时间</strong>
          <span>${items.length} 门仍在当前工作区</span>
        </div>
        <div class="beams-unscheduled-list">
          ${items.map(unscheduledLessonHtml).join("")}
        </div>
      </div>
    `;
  }

  function unscheduledLessonHtml(item) {
    const applied = isAppliedLesson(item);
    const status = applied ? "已选" : "本地暂存";
    const meta = [
      item.no || item.code,
      item.credits ? `${formatPlainNumber(item.credits)} 学分` : "",
      item.teachers?.length ? item.teachers.join("、") : ""
    ].filter(Boolean).join(" · ");
    const details = scheduleDetailLines(item).join("；") || "EAMS 未提供具体周次/节次。";
    return `
      <div class="beams-unscheduled-course ${applied ? "is-applied" : "is-staged"}" title="${escapeHtml(details)}">
        <div class="beams-unscheduled-course-top">
          <strong>${escapeHtml(item.name || "未命名课程")}</strong>
          <em>${escapeHtml(status)}</em>
        </div>
        ${meta ? `<span>${escapeHtml(meta)}</span>` : ""}
      </div>
    `;
  }

  function timetableBlocks(items, extra = {}) {
    const blocks = [];
    for (const item of items) {
      for (const slot of item.arrangeInfo || []) {
        const day = Number(slot.weekDay);
        const unitRange = slotUnitRange(slot);
        const range = slotMinuteRange(slot) || slotMinuteRangeFromUnits(unitRange);
        if (!day || day < 1 || day > 7 || !unitRange || !range) continue;
        blocks.push({
          item,
          slot,
          day,
          startMinute: range[0],
          endMinute: range[1],
          startUnit: unitRange[0],
          endUnit: unitRange[1],
          kind: extra.kind || (isAppliedLesson(item) ? "applied" : "staged"),
          isOverlay: Boolean(extra.isOverlay)
        });
      }
    }
    return mergeContinuousTimetableBlocks(blocks)
      .sort((a, b) => a.day - b.day || a.startUnit - b.startUnit || a.endUnit - b.endUnit || compareTimetableLayoutBlocks(a, b));
  }

  function timetablePreviewBlocks(item) {
    const byDay = new Map();
    for (const slot of item.arrangeInfo || []) {
      const day = Number(slot.weekDay);
      const unitRange = slotUnitRange(slot);
      if (!day || day < 1 || day > 7 || !unitRange) continue;
      const bucket = byDay.get(day) || { day, ranges: [], slots: [] };
      bucket.ranges.push(unitRange);
      bucket.slots.push(slot);
      byDay.set(day, bucket);
    }

    const blocks = [];
    for (const bucket of byDay.values()) {
      for (const [startUnit, endUnit] of mergeUnitRanges(bucket.ranges)) {
        const range = slotMinuteRangeFromUnits([startUnit, endUnit]);
        if (!range) continue;
        const dayName = DAYS[bucket.day] || "";
        blocks.push({
          item,
          slot: bucket.slots[0] || {},
          slots: bucket.slots,
          day: bucket.day,
          startMinute: range[0],
          endMinute: range[1],
          startUnit,
          endUnit,
          kind: "preview",
          isPreview: true,
          isCompact: true,
          previewTitle: `${dayName} ${formatUnitRanges([[startUnit, endUnit]])}节`,
          previewRoomText: "覆盖节次"
        });
      }
    }
    return blocks.sort((a, b) => a.day - b.day || a.startUnit - b.startUnit || a.endUnit - b.endUnit);
  }

  function compareTimetableLayoutBlocks(a, b) {
    const rankA = timetableBlockPriority(a);
    const rankB = timetableBlockPriority(b);
    if (rankA !== rankB) return rankA - rankB;
    if (a.startUnit !== b.startUnit) return a.startUnit - b.startUnit;
    const durationA = (a.endUnit || a.startUnit) - (a.startUnit || 0);
    const durationB = (b.endUnit || b.startUnit) - (b.startUnit || 0);
    if (durationA !== durationB) return durationB - durationA;
    const nameCompare = cleanText(a.item?.name).localeCompare(cleanText(b.item?.name), "zh-Hans-CN");
    if (nameCompare) return nameCompare;
    return asText(a.item?.id).localeCompare(asText(b.item?.id));
  }

  function timetableBlockPriority(block) {
    if (block?.kind === "applied" || isAppliedLesson(block?.item)) return 0;
    if (block?.kind === "staged" || block?.isOverlay) return 1;
    return 2;
  }

  function layoutTimetableGroups(blocks, { maxVisibleLanes = TIMETABLE_MAX_VISIBLE_LANES } = {}) {
    const groups = [];
    const byDay = new Map();
    for (const block of blocks) {
      const bucket = byDay.get(block.day) || [];
      bucket.push(block);
      byDay.set(block.day, bucket);
    }

    for (const [day, dayBlocks] of [...byDay.entries()].sort((a, b) => a[0] - b[0])) {
      const overlapGroups = collectTimetableOverlapGroups(dayBlocks);
      overlapGroups.forEach((groupBlocks, groupIndex) => {
        const assignedBlocks = assignTimetableGroupLanes(groupBlocks);
        const laneCount = Math.max(1, ...assignedBlocks.map((block) => (block.layoutLaneIndex || 0) + 1));
        const visibleLaneCount = Math.min(Math.max(1, maxVisibleLanes), laneCount);
        const startUnit = Math.min(...assignedBlocks.map((block) => block.startUnit));
        const endUnit = Math.max(...assignedBlocks.map((block) => block.endUnit));
        const hasRealConflict = assignedBlocks.some((a, i) =>
          assignedBlocks.slice(i + 1).some((b) => timetableBlocksOverlap(a, b))
        );
        const isWeekSplit = laneCount > 1 && !hasRealConflict;
        const compactGroup = laneCount > 1 || assignedBlocks.some((block) => block.isOverlay);
        const groupId = createTimetableGroupId(day, groupIndex, assignedBlocks);
        const visibleBlocks = [];
        const hiddenBlocks = [];

        for (const block of assignedBlocks) {
          const nextBlock = {
            ...block,
            groupId,
            groupStartUnit: startUnit,
            groupEndUnit: endUnit,
            groupLaneCount: laneCount,
            layoutLaneCount: visibleLaneCount,
            hasRealConflict,
            isWeekSplit,
            isCompact: Boolean(block.isCompact || compactGroup),
            isGroupMember: laneCount > 1 || Boolean(block.isOverlay)
          };
          if ((nextBlock.layoutLaneIndex || 0) < visibleLaneCount) visibleBlocks.push(nextBlock);
          else hiddenBlocks.push(nextBlock);
        }

        groups.push({
          id: groupId,
          day,
          startUnit,
          endUnit,
          laneCount,
          visibleLaneCount,
          hasRealConflict,
          isWeekSplit,
          visibleBlocks: visibleBlocks.sort((a, b) => (a.layoutLaneIndex || 0) - (b.layoutLaneIndex || 0) || compareTimetableLayoutBlocks(a, b)),
          hiddenBlocks: hiddenBlocks.sort(compareTimetableLayoutBlocks),
          isCompact: compactGroup
        });
      });
    }

    groups.sort((a, b) => a.day - b.day || a.startUnit - b.startUnit || a.endUnit - b.endUnit || a.id.localeCompare(b.id));
    return {
      groups,
      validGroupIds: new Set(groups.map((group) => group.id))
    };
  }

  function collectTimetableOverlapGroups(dayBlocks) {
    const remaining = dayBlocks.slice().sort((a, b) => a.startUnit - b.startUnit || a.endUnit - b.endUnit || compareTimetableLayoutBlocks(a, b));
    const groups = [];
    while (remaining.length) {
      const group = [remaining.shift()];
      let changed = true;
      while (changed) {
        changed = false;
        for (let index = remaining.length - 1; index >= 0; index -= 1) {
          if (group.some((other) => timetableVisualBlocksOverlap(other, remaining[index]))) {
            group.push(remaining[index]);
            remaining.splice(index, 1);
            changed = true;
          }
        }
      }
      groups.push(group.sort(compareTimetableLayoutBlocks));
    }
    return groups.sort((a, b) => {
      const aStart = Math.min(...a.map((block) => block.startUnit));
      const bStart = Math.min(...b.map((block) => block.startUnit));
      if (aStart !== bStart) return aStart - bStart;
      const aEnd = Math.max(...a.map((block) => block.endUnit));
      const bEnd = Math.max(...b.map((block) => block.endUnit));
      return aEnd - bEnd;
    });
  }

  function assignTimetableGroupLanes(groupBlocks) {
    const chronological = groupBlocks.slice().sort((a, b) =>
      a.startUnit - b.startUnit ||
      a.endUnit - b.endUnit ||
      compareTimetableLayoutBlocks(a, b)
    );
    const lanes = [];
    const staged = [];
    for (const block of chronological) {
      let laneIndex = lanes.findIndex((laneBlocks) => !laneBlocks.some((other) => timetableVisualBlocksOverlap(block, other)));
      if (laneIndex < 0) {
        laneIndex = lanes.length;
        lanes.push([]);
      }
      lanes[laneIndex].push(block);
      staged.push({ ...block, __laneIndex: laneIndex });
    }

    const laneOrder = lanes.map((laneBlocks, laneIndex) => ({
      laneIndex,
      keyBlock: laneBlocks.slice().sort(compareTimetableLayoutBlocks)[0],
      earliestStart: Math.min(...laneBlocks.map((block) => block.startUnit))
    })).sort((a, b) =>
      compareTimetableLayoutBlocks(a.keyBlock, b.keyBlock) ||
      a.earliestStart - b.earliestStart ||
      a.laneIndex - b.laneIndex
    );
    const laneMap = new Map(laneOrder.map((lane, index) => [lane.laneIndex, index]));

    return staged
      .map(({ __laneIndex, ...block }) => ({
        ...block,
        layoutLaneIndex: laneMap.get(__laneIndex) || 0
      }))
      .sort(compareTimetableLayoutBlocks);
  }

  function createTimetableGroupId(day, index, members) {
    const key = members
      .map((block) => [
        asText(block.item?.id),
        `${block.startUnit}-${block.endUnit}`,
        asText(block.slot?.weekState) || asText(block.slot?.weekStateDigest)
      ].join(":"))
      .sort()
      .join("|");
    return `beams-group-${day}-${index}-${hashText(key)}`;
  }

  function trimPinnedTimetableOverflowGroups(validGroupIds) {
    if (!pinnedTimetableOverflowGroups.size) return;
    pinnedTimetableOverflowGroups = new Set(
      [...pinnedTimetableOverflowGroups].filter((groupId) => validGroupIds.has(groupId))
    );
  }

  function togglePinnedTimetableOverflow(groupId, anchorEl = null) {
    if (!groupId) return;
    if (pinnedTimetableOverflowGroups.has(groupId)) {
      pinnedTimetableOverflowGroups.delete(groupId);
      hideFloatingTimetablePopover();
    } else {
      pinnedTimetableOverflowGroups.clear();
      pinnedTimetableOverflowGroups.add(groupId);
    }
    renderPlanTimetable(panel?.querySelector('[data-role="timetable"]'));
    if (pinnedTimetableOverflowGroups.has(groupId) && !anchorEl) {
      const btn = panel?.querySelector(`.beams-time-overflow-toggle[data-group-id="${cssEscape(groupId)}"]`);
      if (btn) showTimetableOverflowPopover(groupId, btn, true);
    }
  }

  function timetableGroupHtml(group, metrics) {
    const top = Math.max(0, calendarUnitTopPx(group.startUnit, metrics)) + 2;
    const height = Math.max(24, Math.round((group.endUnit - group.startUnit + 1) * metrics.rowHeight) - 4);
    const isOpen = pinnedTimetableOverflowGroups.has(group.id);
    const hiddenCount = group.hiddenBlocks.length;
    if (hiddenCount) {
      const overflowHtml = `
        <div class="beams-time-overflow-title">同时段其它课程 (${hiddenCount})</div>
        <div class="beams-time-overflow-list">
          ${group.hiddenBlocks.map(timetableOverflowEntryHtml).join("")}
        </div>
      `;
      timetablePopoverContentMap.set(`overflow:${group.id}`, overflowHtml);
    }
    return `
      <div
        class="beams-time-group ${isOpen ? "is-open" : ""}"
        data-group-id="${escapeHtml(group.id)}"
        style="top:${top}px;height:${height}px"
      >
        ${group.visibleBlocks.map((block) => timetableBlockHtml(block, metrics)).join("")}
        ${hiddenCount ? `
          <div class="beams-time-overflow ${isOpen ? "is-open" : ""}">
            <button
              type="button"
              class="beams-time-overflow-toggle"
              data-action="toggleOverflowGroup"
              data-group-id="${escapeHtml(group.id)}"
              aria-expanded="${isOpen ? "true" : "false"}"
              title="${escapeHtml(`该时段还有 ${hiddenCount} 门课程`)}"
            >+${escapeHtml(String(hiddenCount))}</button>
          </div>
        ` : ""}
      </div>
    `;
  }

  function timetableOverflowEntryHtml(block) {
    const item = block.item;
    const title = timetableBlockTitle(block);
    const summary = [item.no || item.code || "", item.teachers?.join("、") || ""].filter(Boolean).join(" · ");
    const detailParts = [
      timetableBlockRangeLabel(block),
      timetableBlockTimeText(block),
      timetableBlockWeekText(block) ? `${timetableBlockWeekText(block)}周` : "",
      blockRoomsText(block)
    ].filter(Boolean);
    return `
      <button
        type="button"
        class="beams-time-overflow-entry"
        data-action="focusLesson"
        data-lesson-id="${escapeHtml(item.id)}"
        title="${escapeHtml(title)}"
      >
        <div class="beams-time-overflow-entry-top">
          <strong>${escapeHtml(item.name || item.no || item.code || "未命名课程")}</strong>
          <em>${escapeHtml(timetableBlockStatus(block))}</em>
        </div>
        ${summary ? `<span class="beams-time-overflow-summary">${escapeHtml(summary)}</span>` : ""}
        <span>${escapeHtml(detailParts.join(" · ") || "查看课程卡")}</span>
      </button>
    `;
  }

  function mergeContinuousTimetableBlocks(blocks) {
    const byLessonDay = new Map();
    for (const block of blocks) {
      const key = `${block.item.id}:${block.day}:${block.isPreview ? 1 : 0}:${block.isOverlay ? 1 : 0}`;
      const bucket = byLessonDay.get(key) || [];
      bucket.push(block);
      byLessonDay.set(key, bucket);
    }

    const merged = [];
    for (const bucket of byLessonDay.values()) {
      bucket.sort((a, b) => a.startUnit - b.startUnit || a.endUnit - b.endUnit || (a.startMinute || 0) - (b.startMinute || 0));
      const dayMerged = [];
      for (const block of bucket) {
        const match = dayMerged.find((existing) => {
          const sameWeeks = asText(existing.slot?.weekState) === asText(block.slot?.weekState) &&
            asText(existing.slot?.weekStateDigest) === asText(block.slot?.weekStateDigest);
          const sameRoom = asText(existing.slot?.rooms || existing.slot?.room) === asText(block.slot?.rooms || block.slot?.room);
          const touches = block.startUnit <= (existing.endUnit || 0) + 1 && existing.startUnit <= (block.endUnit || 0) + 1;
          const overlaps = block.startUnit <= (existing.endUnit || 0) && existing.startUnit <= (block.endUnit || 0);
          return (sameWeeks && sameRoom && touches) || overlaps;
        });
        if (match) {
          match.startMinute = Math.min(match.startMinute, block.startMinute);
          match.endMinute = Math.max(match.endMinute, block.endMinute);
          if (block.startUnit !== match.startUnit || block.endUnit !== match.endUnit) {
            match.hasVaryingUnits = true;
          }
          match.startUnit = Math.min(match.startUnit || block.startUnit, block.startUnit);
          match.endUnit = Math.max(match.endUnit || 0, block.endUnit || 0);
          match.slots.push(block.slot);
        } else {
          dayMerged.push({ ...block, slots: block.slot ? [block.slot] : [] });
        }
      }
      merged.push(...dayMerged);
    }
    return merged;
  }

  function timetableBlocksOverlap(a, b) {
    return a.day === b.day &&
      a.startUnit <= b.endUnit &&
      b.startUnit <= a.endUnit &&
      weeksOverlap(a.slot?.weekState, b.slot?.weekState);
  }

  function timetableVisualBlocksOverlap(a, b) {
    return a.day === b.day &&
      a.startUnit <= b.endUnit &&
      b.startUnit <= a.endUnit;
  }

  function slotUnitRange(slot) {
    const startUnit = clampPeriodUnit(Number(slot.startUnit));
    const endUnit = clampPeriodUnit(Number(slot.endUnit) || Number(slot.startUnit));
    if (startUnit && endUnit && endUnit >= startUnit) return [startUnit, endUnit];
    return periodRangeFromMinutes(slotMinuteRange(slot));
  }

  function clampPeriodUnit(value) {
    return Number.isFinite(value) && value >= 1 && value <= PERIOD_COUNT ? value : 0;
  }

  function slotMinuteRangeFromUnits(unitRange) {
    if (!unitRange) return null;
    const start = PERIOD_MINUTES[unitRange[0]]?.[0];
    const end = PERIOD_MINUTES[unitRange[1]]?.[1];
    if (Number.isFinite(start) && Number.isFinite(end)) return normalizeMinuteRange(start, end);
    return null;
  }

  function periodRangeFromMinutes(range) {
    if (!range) return null;
    const [start, end] = range;
    let startUnit = 0;
    let endUnit = 0;
    for (let period = 1; period <= PERIOD_COUNT; period += 1) {
      const periodRange = PERIOD_MINUTES[period];
      if (!startUnit && start < periodRange[1]) startUnit = period;
      if (end > periodRange[0]) endUnit = period;
    }
    if (startUnit && endUnit && endUnit >= startUnit) return [startUnit, endUnit];
    return null;
  }

  function slotMinuteRange(slot) {
    const clockStart = clockValueToMinutes(slot.startTime);
    const clockEnd = clockValueToMinutes(slot.endTime);
    if (clockStart !== null && clockEnd !== null) {
      return normalizeMinuteRange(clockStart, clockEnd);
    }

    const startUnit = Number(slot.startUnit);
    const endUnit = Number(slot.endUnit) || startUnit;
    const start = PERIOD_MINUTES[startUnit]?.[0];
    const end = PERIOD_MINUTES[endUnit]?.[1];
    if (Number.isFinite(start) && Number.isFinite(end)) return normalizeMinuteRange(start, end);
    return null;
  }

  function normalizeMinuteRange(start, end) {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
    if (end <= start) end += 24 * 60;
    return [start, end];
  }

  function clockValueToMinutes(value) {
    const text = asText(value).trim();
    if (!text) return null;
    const colon = text.match(/^(\d{1,2})\s*:\s*(\d{2})$/);
    if (colon) return Number(colon[1]) * 60 + Number(colon[2]);
    const compact = text.padStart(4, "0").match(/^(\d{2})(\d{2})$/);
    if (compact) return Number(compact[1]) * 60 + Number(compact[2]);
    return null;
  }

  function formatMinutesClock(minute) {
    const value = ((minute % (24 * 60)) + (24 * 60)) % (24 * 60);
    const hour = Math.floor(value / 60);
    const minutes = value % 60;
    return `${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  }

  function formatMinuteRange(start, end) {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return "";
    return `${formatMinutesClock(start)}-${formatMinutesClock(end)}`;
  }

  function calendarMetrics() {
    const scrollEl = panel?.querySelector(".beams-calendar-scroll");
    const rowHeight = computeTimetableRowHeight(scrollEl);
    measuredTimetableRowHeight = rowHeight;
    return {
      periodCount: PERIOD_COUNT,
      rowHeight,
      height: PERIOD_COUNT * rowHeight
    };
  }

  function calendarPeriodMarks(metrics) {
    const result = [];
    for (let period = 1; period <= metrics.periodCount; period += 1) {
      const startMin = PERIOD_MINUTES[period]?.[0];
      result.push({
        period,
        labelTop: Math.round((period - 0.5) * metrics.rowHeight),
        label: `第${period}节`,
        clock: Number.isFinite(startMin) ? formatMinutesClock(startMin) : ""
      });
    }
    return result;
  }

  function calendarLineMarks(metrics) {
    return [...Array(metrics.periodCount + 1)].map((_, index) => ({
      top: Math.round(index * metrics.rowHeight)
    }));
  }

  function calendarUnitTopPx(unit, metrics) {
    return Math.round((unit - 1) * metrics.rowHeight);
  }

  function timetableBlockHtml(block, metrics) {
    const { item } = block;
    const preview = Boolean(block.isPreview);
    const overlay = Boolean(block.isOverlay);
    const inGroup = Number.isFinite(block.groupStartUnit);
    const laneCount = preview ? 1 : Math.max(1, block.layoutLaneCount || block.groupLaneCount || 1);
    const laneWidth = preview ? 100 : 100 / laneCount;
    const top = inGroup ?
      Math.max(0, Math.round((block.startUnit - block.groupStartUnit) * metrics.rowHeight)) :
      Math.max(0, calendarUnitTopPx(block.startUnit, metrics)) + 2;
    const height = Math.max(24, Math.round((block.endUnit - block.startUnit + 1) * metrics.rowHeight) - 4);
    const compact = Boolean(block.isCompact || preview || laneCount > 1 || height < 52);
    const left = preview ? "6px" : `calc(${(block.layoutLaneIndex || 0) * laneWidth}% + 2px)`;
    const width = preview ? "calc(100% - 12px)" : `calc(${laneWidth}% - 4px)`;
    const status = timetableBlockStatus(block);
    const showStatusPill = preview || status === "暂存";
    const timeText = timetableBlockTimeText(block);
    const roomText = block.previewRoomText || blockRoomsText(block, { compact }) || "地点未标明";
    const weeksText = preview ? "" : timetableBlockWeekText(block);
    const title = timetableBlockTitle(block);
    const popKey = preview ? "" : `block:${item.id || ""}:${block.day || 0}:${block.startUnit || 0}-${block.endUnit || 0}:${overlay ? 1 : 0}`;
    if (popKey) {
      timetablePopoverContentMap.set(popKey, timetableCompactDetailPopoverHtml(block));
    }

    let metaHtml = "";
    const wrapCompact = compact && laneCount > 1 && height >= 64;
    if (compact) {
      const compactSub = laneCount > 1 ?
        (weeksText ? `${weeksText}周` : (item.no || item.code || "")) :
        [weeksText ? `${weeksText}周` : "", item.no || item.code || ""].filter(Boolean).join(" · ");
      metaHtml = compactSub ? `<span class="beams-calendar-compact-sub">${escapeHtml(compactSub)}</span>` : "";
    } else if (height >= 74) {
      const weekLabel = weeksText ? `${weeksText}周${block.hasVaryingUnits ? "·分段" : ""}` : "";
      metaHtml = `
        <span class="beams-calendar-course-code beams-mono">${escapeHtml(item.no || item.code || "")}</span>
        <span class="beams-calendar-room">${escapeHtml(roomText)}</span>
        <span class="beams-calendar-time beams-mono">${escapeHtml(timeText)}</span>
        ${weekLabel ? `<span class="beams-calendar-weeks">${escapeHtml(weekLabel)}</span>` : ""}
      `;
    } else {
      const codeWeeks = [item.no || item.code || "", weeksText ? `${weeksText}周` : ""].filter(Boolean).join(" · ");
      metaHtml = `
        <span class="beams-calendar-course-code beams-mono">${escapeHtml(codeWeeks)}</span>
        <span class="beams-calendar-room">${escapeHtml(roomText)}</span>
        <span class="beams-calendar-time beams-mono">${escapeHtml(timeText)}</span>
      `;
    }

    const classes = [
      "beams-time-course",
      preview ? "is-preview" : overlay ? "is-staged-overlay" : isAppliedLesson(item) ? "is-applied" : "is-staged",
      compact ? "is-compact" : "",
      wrapCompact ? "is-compact-wrap" : "",
      block.isGroupMember ? "is-group-member" : "",
      block.isWeekSplit ? "is-week-split" : "",
      block.hasRealConflict ? "is-real-conflict" : ""
    ].filter(Boolean).join(" ");

    return `
      <div
        class="${classes}"
        style="top:${top}px;height:${height}px;left:${left};width:${width}"
        ${preview ? "" : 'tabindex="0" role="button"'}
        ${popKey ? `data-popover-key="${escapeHtml(popKey)}"` : ""}
        data-lesson-id="${escapeHtml(item.id || "")}"
        data-day="${escapeHtml(String(block.day || 0))}"
        data-start-unit="${escapeHtml(String(block.startUnit || 0))}"
        data-end-unit="${escapeHtml(String(block.endUnit || 0))}"
        title="${escapeHtml(title)}"
      >
        <div class="beams-time-course-body">
          <div class="beams-calendar-course-top">
            <strong>${escapeHtml(shortTimetableName(item.name, wrapCompact ? 18 : compact ? (laneCount > 1 ? 8 : 14) : 20))}</strong>
            ${showStatusPill ? `<em>${escapeHtml(status)}</em>` : ""}
          </div>
          ${metaHtml}
        </div>
      </div>
    `;
  }

  function timetableCompactDetailPopoverHtml(block) {
    const item = block.item || {};
    const status = timetableBlockStatus(block);
    const applied = isAppliedLesson(item);
    const codeText = [item.no || item.code || "", creditText(item)].filter(Boolean).join(" · ");
    const teacherText = item.teachers?.join("、") || "";
    const segmentLines = uniqueValues((block.slots || [block.slot]).filter(Boolean).map(scheduleSlotLine).filter(Boolean));
    const singleSummary = !segmentLines.length ? [
      [timetableBlockRangeLabel(block), timetableBlockTimeText(block)].filter(Boolean).join(" · "),
      timetableBlockWeekText(block) ? `${timetableBlockWeekText(block)}周` : "",
      block.previewRoomText || blockRoomsText(block) || "地点未标明"
    ].filter(Boolean) : [];
    const dayName = DAYS[block.day] || "";

    return `
      <div class="beams-time-course-pop-inner">
        <div class="beams-time-course-pop-top">
          <strong>${escapeHtml(item.name || item.no || item.code || "未命名课程")}</strong>
          <em class="${applied ? "is-applied" : "is-staged"}">${escapeHtml(status)}</em>
        </div>
        ${codeText ? `<span class="beams-time-course-pop-summary beams-mono">${escapeHtml(codeText)}</span>` : ""}
        ${teacherText ? `<span>教师：${escapeHtml(teacherText)}</span>` : ""}
        ${segmentLines.map((line) => `<span class="beams-pop-segment">${escapeHtml(line)}</span>`).join("")}
        ${singleSummary.map((line) => `<span>${escapeHtml(line)}</span>`).join("")}
        <div class="beams-pop-actions">
          ${item.id ? `<button type="button" data-action="focusLesson" data-lesson-id="${escapeHtml(item.id)}">定位课程</button>` : ""}
          ${dayName ? `<button type="button" data-action="pickSlot" data-day="${escapeHtml(dayName)}" data-period="${escapeHtml(String(block.startUnit || 1))}">查${escapeHtml(dayName)}第${escapeHtml(String(block.startUnit || 1))}节</button>` : ""}
          ${item.id ? (applied ?
            `<button type="button" class="is-danger-subtle" data-action="origin" data-origin-kind="drop" data-lesson-id="${escapeHtml(item.id)}">退课</button>` :
            `<button type="button" data-action="planToggle" data-lesson-id="${escapeHtml(item.id)}">移出暂存</button>`) : ""}
        </div>
      </div>
    `;
  }

  function timetableBlockStatus(block) {
    if (block.isPreview) return "预览";
    if (block.kind === "applied" || isAppliedLesson(block.item)) return "已选";
    return "暂存";
  }

  function timetableBlockTimeText(block) {
    return formatMinuteRange(block.startMinute, block.endMinute) || formatTimeRange(block.slot?.startTime, block.slot?.endTime) || timetableBlockRangeLabel(block);
  }

  function timetableBlockRangeLabel(block) {
    return formatUnitRanges([[block.startUnit, block.endUnit]]) + "节";
  }

  function compactWeekDigests(digests) {
    const cleaned = uniqueValues(digests.map((d) => asText(d).replace(/周$/g, "").trim()).filter(Boolean));
    if (!cleaned.length) return "";
    if (cleaned.length === 1) return cleaned[0];
    const intervals = [];
    for (const part of cleaned) {
      for (const token of part.split(/[,，、\s]+/).filter(Boolean)) {
        const range = token.match(/^(\d+)(?:-(\d+))?$/);
        if (!range) return cleaned.join(" / ");
        const a = Number(range[1]);
        const b = range[2] ? Number(range[2]) : a;
        intervals.push([Math.min(a, b), Math.max(a, b)]);
      }
    }
    if (!intervals.length) return cleaned.join(" / ");
    intervals.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const merged = [intervals[0].slice()];
    for (let i = 1; i < intervals.length; i += 1) {
      const prev = merged[merged.length - 1];
      const cur = intervals[i];
      if (cur[0] <= prev[1] + 1) prev[1] = Math.max(prev[1], cur[1]);
      else merged.push(cur.slice());
    }
    return merged.map(([s, e]) => (s === e ? `${s}` : `${s}-${e}`)).join(",");
  }

  function timetableBlockWeekText(block) {
    const slotDigests = (block.slots || (block.slot ? [block.slot] : []))
      .map((slot) => asText(slot?.weekStateDigest))
      .filter(Boolean);
    return compactWeekDigests(slotDigests);
  }

  function timetableBlockTitle(block) {
    if (block.previewTitle) return `${itemLabel(block.item)}：${block.previewTitle}`;
    const details = uniqueValues((block.slots || [block.slot]).map(scheduleSlotLine).filter(Boolean)).join("；");
    if (details) return `${itemLabel(block.item)}：${details}`;
    return itemLabel(block.item);
  }

  function itemLabel(item) {
    return [item?.no || item?.code, item?.name].filter(Boolean).join(" ");
  }

  function blockRoomsText(block, { compact = false } = {}) {
    const rooms = uniqueValues((block.slots || [block.slot])
      .map((slot) => asText(slot?.rooms) || asText(slot?.room))
      .filter(Boolean));
    if (!rooms.length) return "";
    if (rooms.length === 1) return rooms[0];
    return compact || rooms.length > 2 ? `${rooms[0]} 等${rooms.length}处` : rooms.join(" / ");
  }

  function shortTimetableName(value, maxLength = 18) {
    const text = cleanText(value);
    if (!text) return "未命名课程";
    return text.length > maxLength ? `${text.slice(0, Math.max(1, maxLength - 1))}...` : text;
  }

  function planGapLabel(gap) {
    if (gap.kind === "required") {
      return `待修 ${shortPlanCourseLabel(gap)}`;
    }
    const amount = formatPlanGapMissing(gap);
    if (amount) {
      return `${gap.category || "课程类别"}差 ${amount}`;
    }
    return gap.category || gap.name || "培养方案条目";
  }

  function shortPlanCourseLabel(gap) {
    const code = gap.code || "";
    const name = cleanText(gap.name || "");
    if (!name) return code || "课程";
    const clipped = name.length > 28 ? `${name.slice(0, 27)}...` : name;
    return code ? `${code} ${clipped}` : clipped;
  }

  function formatPlanGapMissing(gap) {
    const parts = [];
    if (gap.missingCredit > 0) parts.push(formatPlanAmount(gap.missingCredit, "credit"));
    if (gap.missingCourses > 0) parts.push(formatPlanAmount(gap.missingCourses, "course"));
    if (!parts.length && gap.missing > 0) parts.push(formatPlanAmount(gap.missing, gap.unit));
    return parts.join(" / ");
  }

  function formatPlanAmount(amount, unit) {
    const value = Number.isInteger(amount) ? String(amount) : String(amount).replace(/\.0+$/, "");
    return unit === "course" ? `${value} 门` : `${value} 学分`;
  }

  function buildQueryTokens(query) {
    return tokenize(query).map(buildSearchToken).filter(Boolean);
  }

  function buildSearchToken(value) {
    const plain = normalizeSearchText(value);
    const compact = plain.replace(/\s+/g, "");
    if (!compact) return null;
    return {
      plain,
      compact,
      isLatin: LATIN_SEARCH_RE.test(compact)
    };
  }

  function isCourseNoOnlyQuery(query) {
    return COURSE_NO_ONLY_QUERY_RE.test(normalizeSearchText(query));
  }

  function lessonMatchesQueryToken(item, token) {
    return searchIndexMatches(item?.searchIndex?.all, token);
  }

  function lessonNoContainsQuery(item, token) {
    const index = item?.searchIndex?.no;
    if (!index || !token) return false;
    return index.plain.includes(token.plain) || index.compact.includes(token.compact);
  }

  function searchIndexMatches(index, token) {
    if (!index || !token) return false;
    if (index.plain.includes(token.plain) || index.compact.includes(token.compact)) return true;
    if (token.isLatin && (index.pinyinCompact.includes(token.compact) || index.initials.includes(token.compact))) return true;
    if (token.compact.length < 2) return false;
    if (isSubsequenceMatch(token.compact, index.compact)) return true;
    if (token.isLatin && (isSubsequenceMatch(token.compact, index.pinyinCompact) || isSubsequenceMatch(token.compact, index.initials))) return true;
    return false;
  }

  function searchIndexScore(index, token, weights = {}) {
    if (!index || !token) return 0;
    let score = 0;
    if (index.plain.includes(token.plain) || index.compact.includes(token.compact)) score = Math.max(score, weights.direct || 0);
    if (token.isLatin && index.pinyinCompact.includes(token.compact)) score = Math.max(score, weights.pinyin || 0);
    if (token.isLatin && index.initials.includes(token.compact)) score = Math.max(score, weights.initials || 0);
    if (token.compact.length >= 2) {
      if (isSubsequenceMatch(token.compact, index.compact)) score = Math.max(score, weights.fuzzy || 0);
      if (token.isLatin && isSubsequenceMatch(token.compact, index.pinyinCompact)) score = Math.max(score, weights.fuzzyPinyin || weights.fuzzy || 0);
      if (token.isLatin && isSubsequenceMatch(token.compact, index.initials)) score = Math.max(score, weights.fuzzyInitials || weights.fuzzyPinyin || weights.fuzzy || 0);
    }
    return score;
  }

  function isSubsequenceMatch(needle, haystack) {
    if (!needle || !haystack) return false;
    let offset = 0;
    for (const char of haystack) {
      if (char !== needle[offset]) continue;
      offset += 1;
      if (offset === needle.length) return true;
    }
    return false;
  }

  function filteredLessons() {
    const tokens = buildQueryTokens(state.query);
    const onlyCourseNo = isCourseNoOnlyQuery(state.query);
    const courseNoToken = onlyCourseNo ? buildSearchToken(state.query) : null;
    const selectedIds = new Set();
    const result = [];

    for (const item of lessons) {
      if (state.onlyFavorites && !favorites.has(item.id)) continue;
      if (state.type && item.category !== state.type) continue;
      if (state.dept && item.dept !== state.dept) continue;
      if (state.credit && `${item.credits}` !== state.credit) continue;
      if (state.gradeRecord && item.gradeRecord !== state.gradeRecord) continue;
      if (state.status === "elected" && !item.elected) continue;
      if (state.status === "electable" && (!item.electable || item.elected)) continue;
      if (state.status === "preElect" && !item.preElect) continue;
      if (state.day && !hasDay(item, state.day)) continue;
      if (state.period && !hasPeriod(item, Number(state.period))) continue;
      if (state.availability === "available" && !(item.available !== null && item.available > 0)) continue;
      if (state.availability === "full" && !(item.available !== null && item.available <= 0)) continue;
      if (state.availability === "unknown" && item.available !== null) continue;
      if (state.coursebench === "rated" && !(item.courseBenchRating && item.courseBenchRating.commentCount > 0)) continue;
      if (state.coursebench === "high" && !(item.courseBenchRating && item.courseBenchRating.commentCount > 0 && item.courseBenchRating.average >= 4)) continue;
      if (state.coursebench === "goodGrading" && !(item.courseBenchRating && item.courseBenchRating.commentCount > 0 && item.courseBenchRating.gradingScore >= 4)) continue;
      if (state.hideConflict && hasVisibleConflict(item)) continue;
      if (state.onlyPlanGaps && !hasCurriculumPlanGap(item)) continue;
      if (courseNoToken && !lessonNoContainsQuery(item, courseNoToken)) continue;
      if (!courseNoToken && tokens.length && !tokens.every((token) => lessonMatchesQueryToken(item, token))) continue;
      item.__score = scoreLesson(item, tokens, courseNoToken);
      result.push(item);
      selectedIds.add(item.id);
    }

    result.sort(compareLessons);
    result.selectedIds = selectedIds;
    return result;
  }

  function compareLessons(a, b) {
    const hasQuery = Boolean(cleanText(state.query));
    if (state.sort === "name") return a.name.localeCompare(b.name, "zh-Hans-CN") || a.no.localeCompare(b.no);
    if (state.sort === "credit") return b.credits - a.credits || a.name.localeCompare(b.name, "zh-Hans-CN");
    if (state.sort === "available") return availabilityRank(b) - availabilityRank(a) || a.name.localeCompare(b.name, "zh-Hans-CN");
    if (state.sort === "cbScore") return compareCourseBenchLessons(a, b, "average");
    if (state.sort === "cbGrading") return compareCourseBenchLessons(a, b, "gradingScore");
    if (hasQuery) return (b.__score || 0) - (a.__score || 0) || comparePlanGapLessons(a, b) || a.name.localeCompare(b.name, "zh-Hans-CN");
    return comparePlanGapLessons(a, b) || b.__score - a.__score || a.name.localeCompare(b.name, "zh-Hans-CN");
  }

  function courseBenchSortRank(item, metric) {
    const rating = item.courseBenchRating;
    if (!rating || rating.commentCount <= 0) return { tier: 0, primary: -1, secondary: -1, count: 0 };
    const tier = rating.commentCount >= COURSEBENCH_ENOUGH_DATA_THRESHOLD ? 2 : 1;
    const primary = metric === "gradingScore" ? rating.gradingScore : rating.average;
    const secondary = metric === "gradingScore" ? rating.average : rating.gradingScore;
    return { tier, primary, secondary, count: rating.commentCount };
  }

  function compareCourseBenchLessons(a, b, metric) {
    const ra = courseBenchSortRank(a, metric);
    const rb = courseBenchSortRank(b, metric);
    return (
      rb.tier - ra.tier ||
      rb.primary - ra.primary ||
      rb.secondary - ra.secondary ||
      rb.count - ra.count ||
      comparePlanGapLessons(a, b) ||
      a.name.localeCompare(b.name, "zh-Hans-CN") ||
      a.no.localeCompare(b.no)
    );
  }

  function comparePlanGapLessons(a, b) {
    return planGapRank(a) - planGapRank(b) || a.name.localeCompare(b.name, "zh-Hans-CN") || a.no.localeCompare(b.no);
  }

  function planGapRank(item) {
    if (!hasCurriculumPlanGap(item)) return 90;
    if (!isAppliedLesson(item) && item.electable) return 0;
    if (!isAppliedLesson(item)) return 20;
    return 50;
  }

  function availabilityRank(item) {
    return item.available === null ? -9999 : item.available;
  }

  function scoreLesson(item, tokens, courseNoToken = null) {
    if (!tokens.length) return 0;
    if (courseNoToken) return lessonNoContainsQuery(item, courseNoToken) ? 12 : 0;
    let score = 0;
    const search = item.searchIndex || {};
    for (const token of tokens) {
      score += Math.max(
        searchIndexScore(search.code, token, { direct: 12, fuzzy: 4 }),
        searchIndexScore(search.name, token, { direct: 10, pinyin: 9, initials: 8, fuzzy: 5, fuzzyPinyin: 4, fuzzyInitials: 4 }),
        searchIndexScore(search.teachers, token, { direct: 8, pinyin: 7, initials: 6, fuzzy: 4, fuzzyPinyin: 3, fuzzyInitials: 3 }),
        searchIndexScore(search.category, token, { direct: 6, pinyin: 5, initials: 4, fuzzy: 3, fuzzyPinyin: 2, fuzzyInitials: 2 }),
        searchIndexScore(search.dept, token, { direct: 5, pinyin: 4, initials: 3, fuzzy: 2, fuzzyPinyin: 2, fuzzyInitials: 2 }),
        searchIndexScore(search.all, token, { direct: 1, pinyin: 1, initials: 1, fuzzy: 1, fuzzyPinyin: 1, fuzzyInitials: 1 })
      );
    }
    return score;
  }

  function cardHtml(item) {
    const applied = isAppliedLesson(item);
    const isFavorite = favorites.has(item.id);
    const inPlan = activePlanLessonIds().has(item.id);
    const conflict = hasConflict(item);
    const appliedConflicts = conflictingAppliedLessons(item);
    const sandboxConflict = inPlan && hasSandboxConflict(item);
    const planGap = hasCurriculumPlanGap(item);
    const actionsHtml = courseActionHtml(item, appliedConflicts);
    const metaTags = [
      item.teachers.join("、") || "教师未标明",
      creditText(item),
      item.category,
      item.dept,
      item.gradeRecord,
      item.courseMoldName
    ].filter(Boolean);
    const signalsHtml = cardSignalsHtml(item, inPlan, appliedConflicts, conflict, sandboxConflict);
    const sched = buildCardScheduleView(item);
    const cbInlineHtml = courseBenchInlineHtml(item);
    const cbDetailHtml = courseBenchDetailLine(item);
    const hasCourseNotes = Boolean(item.preRequirement || item.remark || item.similarcourses || item.teachClassName);
    const hasExtraDetails = Boolean(sched.extraLines.length || cbDetailHtml || hasCourseNotes);
    const summaryLabel = sched.extraLines.length
      ? `其余 ${sched.extraLines.length} 段安排与课程详情`
      : hasCourseNotes
        ? (cbDetailHtml ? "选课要求与评课详情" : "选课要求与备注")
        : "CourseBench 四维评分";
    const cbButtonTitle = item.courseBenchRating?.id
      ? item.courseBenchRating.commentCount > 0
        ? `直达 CourseBench 评价页（${item.courseBenchRating.rawCode || item.courseBenchRating.code} · ${item.courseBenchRating.commentCount} 条评价）`
        : `直达 CourseBench 课程页（${item.courseBenchRating.rawCode || item.courseBenchRating.code} · 暂无评价）`
      : "复制课程代码并打开 CourseBench 查评课";

    return `
      <article class="beams-card ${isFavorite ? "is-favorite" : ""} ${applied ? "is-applied-card" : ""} ${inPlan && !applied ? "is-in-plan" : ""} ${conflict ? "has-conflict" : ""} ${appliedConflicts.length ? "has-applied-conflict" : ""} ${sandboxConflict ? "has-sandbox-conflict" : ""} ${planGap ? "has-plan-gap" : ""}" data-lesson-id="${escapeHtml(item.id)}">
        <div class="beams-card-main">
          <div class="beams-course">
            <div class="beams-course-title">
              <strong title="${escapeHtml(item.name)}">${highlight(item.name || "未命名课程")}</strong>
              <span class="beams-course-code beams-mono">${escapeHtml(item.no || item.code)}</span>
            </div>
            <div class="beams-meta">${escapeHtml(metaTags.join(" · "))}</div>
          </div>
          <div class="beams-card-right">
            ${capacityHtml(item)}
            ${cbInlineHtml}
          </div>
        </div>
        ${signalsHtml}
        ${sched.html}
        ${hasExtraDetails ? `
          <details class="beams-detail">
            <summary>${escapeHtml(summaryLabel)}</summary>
            ${sched.extraLines.length ? `<ul class="beams-detail-times">${sched.extraLines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul>` : ""}
            ${cbDetailHtml}
            ${detailLine("面向", item.teachClassName)}
            ${detailLine("先修", item.preRequirement)}
            ${detailLine("备注", item.remark)}
            ${detailLine("相近课程", item.similarcourses)}
          </details>
        ` : ""}
        <div class="beams-actions">
          ${actionsHtml}
          <button type="button" class="beams-origin-action is-coursebench" data-action="openCourseBench" title="${escapeHtml(cbButtonTitle)}">评课 ↗</button>
          ${applied ? "" : `<button type="button" class="beams-plan-toggle ${inPlan ? "is-active" : ""}" data-action="planToggle" title="${inPlan ? "从当前方案暂存移除" : "加入当前方案暂存"}">${inPlan ? "已暂存" : "加暂存"}</button>`}
          <button type="button" class="beams-star" data-action="favorite" title="${isFavorite ? "取消收藏" : "收藏"}" aria-label="${isFavorite ? "取消收藏" : "收藏"}">${isFavorite ? "★" : "☆"}</button>
        </div>
      </article>
    `;
  }

  function courseBenchScoreToneClass(rating) {
    if (!rating || rating.commentCount <= 0) return "";
    if (rating.commentCount < COURSEBENCH_ENOUGH_DATA_THRESHOLD) return "is-insufficient";
    if (rating.average >= 4.2) return "is-excellent";
    if (rating.average >= 3.5) return "is-good";
    if (rating.average >= 2.8) return "is-mixed";
    return "is-low";
  }

  function courseBenchBreakdownText(rating) {
    return COURSEBENCH_SCORE_LABELS
      .map((label, idx) => `${label} ${rating.scores[idx].toFixed(1)}`)
      .join(" · ");
  }

  function courseBenchInlineHtml(item) {
    const rating = item.courseBenchRating;
    if (!rating || rating.commentCount <= 0) return "";
    const avgText = rating.average.toFixed(1);
    const toneClass = courseBenchScoreToneClass(rating);
    const suffix = rating.matchedByName ? `（按课程名匹配自 ${rating.rawCode || rating.code}）` : "";
    const lowSampleNote = rating.commentCount < COURSEBENCH_ENOUGH_DATA_THRESHOLD ? " · 评价数较少仅供参考" : "";
    const titleText = `CourseBench 综合 ${rating.average.toFixed(2)}（${rating.commentCount} 条评价）· ${courseBenchBreakdownText(rating)}${lowSampleNote}${suffix}`;
    return `<a class="beams-cb-link beams-mono ${toneClass}" href="${escapeHtml(`${COURSEBENCH_ORIGIN}/course/${rating.id}`)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(titleText)}">★ ${escapeHtml(avgText)} · ${escapeHtml(rating.commentCount)}评</a>`;
  }

  function courseBenchDetailLine(item) {
    const rating = item.courseBenchRating;
    if (!rating || rating.commentCount <= 0) return "";
    const matchNote = rating.matchedByName ? `（按课程名匹配 ${rating.rawCode || rating.code}）` : "";
    const sampleNote = rating.commentCount < COURSEBENCH_ENOUGH_DATA_THRESHOLD ? "，样本较少" : "";
    return `<p class="beams-detail-cb"><b>CourseBench：</b>综合 <span class="beams-mono">${escapeHtml(rating.average.toFixed(2))}</span>（${escapeHtml(rating.commentCount)} 条评价${escapeHtml(sampleNote)}）· 质量 <span class="beams-mono">${escapeHtml(rating.scores[0].toFixed(1))}</span> · 用时 <span class="beams-mono">${escapeHtml(rating.scores[1].toFixed(1))}</span> · 难度 <span class="beams-mono">${escapeHtml(rating.scores[2].toFixed(1))}</span> · 给分 <span class="beams-mono">${escapeHtml(rating.scores[3].toFixed(1))}</span>${escapeHtml(matchNote)}</p>`;
  }

  function detailLine(label, value) {
    return value ? `<p><b>${escapeHtml(label)}：</b>${escapeHtml(value)}</p>` : "";
  }

  function cardSignalsHtml(item, inPlan, appliedConflicts, favoriteConflict, sandboxConflict) {
    const signals = [];
    if (item.elected || item.preElect) signals.push({ className: "is-applied", label: "已选" });
    if (inPlan && !isAppliedLesson(item)) signals.push({ className: "is-staged", label: "暂存" });
    if (appliedConflicts.length) {
      const names = appliedConflicts.map((lesson) => `${lesson.no || lesson.code} ${lesson.name}`).join("；");
      const first = appliedConflicts[0];
      const shortLabel = appliedConflicts.length > 1 ?
        `与 ${first.name || first.no} 等${appliedConflicts.length}门冲突` :
        `与 ${first.name || first.no} 冲突`;
      signals.push({
        className: "is-time-conflict",
        label: shortLabel,
        title: `当前与以下已选课程时间冲突：${names}`
      });
    } else if (sandboxConflict) {
      signals.push({ className: "is-time-conflict", label: "方案内冲突" });
    } else if (favoriteConflict) {
      signals.push({ className: "is-fav-conflict", label: "与收藏冲突" });
    }
    for (const match of curriculumPlanMatches(item).slice(0, 2)) {
      signals.push({
        className: match.kind === "required" ? "is-plan-required" : "is-plan-match",
        label: match.label,
        title: match.title || match.label,
        category: match.kind === "group" ? match.category : ""
      });
    }
    if (!signals.length) return "";
    return `
      <div class="beams-card-signals">
        ${signals.map((sig) => `
          <span class="beams-sig ${escapeHtml(sig.className)}"${sig.title ? ` title="${escapeHtml(sig.title)}"` : ""}>
            <span>${escapeHtml(sig.label)}</span>
            ${sig.category ? `<button type="button" class="beams-sig-mute" data-action="ignorePlanGroup" data-plan-group="${escapeHtml(sig.category)}" title="隐藏「${escapeHtml(sig.category)}」方向缺口提示" aria-label="隐藏「${escapeHtml(sig.category)}」缺口">×</button>` : ""}
          </span>
        `).join("")}
      </div>
    `;
  }

  function planBadgesHtml(item) {
    const matches = curriculumPlanMatches(item).slice(0, 3);
    if (!matches.length) return "";
    return `
      <div class="beams-plan-badges">
        ${matches.map((match) => `<span title="${escapeHtml(match.title || match.label)}">${escapeHtml(match.label)}</span>`).join("")}
      </div>
    `;
  }

  function statusBadgesHtml(item, inPlan = activePlanLessonIds().has(item.id), appliedConflicts = conflictingAppliedLessons(item)) {
    const badges = [];
    if (item.elected || item.preElect) badges.push({ className: "is-applied", label: "已选" });
    if (inPlan && !isAppliedLesson(item)) badges.push({ className: "is-staged", label: "本地暂存" });
    if (appliedConflicts.length) {
      badges.push({
        className: "is-time-conflict",
        label: "与已选冲突",
        title: `当前与以下已选课程时间冲突：${appliedConflicts.map((lesson) => `${lesson.no || lesson.code} ${lesson.name}`).join("；")}`
      });
    }
    if (!badges.length) return "";
    return `
      <div class="beams-status-badges">
        ${badges.map((badge) => `<span class="${escapeHtml(badge.className)}"${badge.title ? ` title="${escapeHtml(badge.title)}"` : ""}>${escapeHtml(badge.label)}</span>`).join("")}
      </div>
    `;
  }

  function buildCardScheduleView(item) {
    const arranged = Array.isArray(item.arrangeInfo) ? item.arrangeInfo : [];
    const lines = [];
    if (arranged.length) {
      // Group matching (units + time + weeks + rooms) across weekdays (e.g. 周二/周四 1-2节)
      const groups = new Map();
      for (const slot of arranged) {
        const dayIndex = Number(slot.weekDay);
        const day = DAYS[dayIndex] || (slot.weekDay ? `周${slot.weekDay}` : "");
        const s = Number(slot.startUnit);
        const e = Number(slot.endUnit);
        const units = Number.isFinite(s) && Number.isFinite(e) ? (s === e ? `${s}节` : `${Math.min(s, e)}-${Math.max(s, e)}节`) : "";
        const time = formatTimeRange(slot.startTime, slot.endTime);
        const weeksRaw = asText(slot.weekStateDigest).replace(/周$/g, "").trim();
        const weeks = weeksRaw ? `${weeksRaw}周` : "";
        const rooms = asText(slot.rooms) || asText(slot.room);
        const sig = `${units}|${time}|${weeks}|${rooms}`;
        const bucket = groups.get(sig) || { days: [], minDay: dayIndex || 99, minUnit: s || 99, units, time, weeks, rooms };
        if (day && !bucket.days.includes(day)) bucket.days.push(day);
        bucket.minDay = Math.min(bucket.minDay, dayIndex || 99);
        bucket.minUnit = Math.min(bucket.minUnit, s || 99);
        groups.set(sig, bucket);
      }
      const sorted = [...groups.values()].sort((a, b) => a.minDay - b.minDay || a.minUnit - b.minUnit);
      for (const g of sorted) {
        const dayLabel = g.days.join("/");
        const slotHead = [dayLabel, g.units].filter(Boolean).join(" ");
        const text = [slotHead, g.time, g.rooms, g.weeks].filter(Boolean).join(" · ");
        if (text) lines.push(text);
      }
    } else {
      lines.push(...scheduleDetailLines(item));
    }

    const cleanLines = uniqueValues(lines);
    if (!cleanLines.length) {
      return {
        html: '<div class="beams-schedule is-empty"><span class="beams-time-empty">时间地点待定</span></div>',
        extraLines: []
      };
    }
    const visible = cleanLines.slice(0, 2);
    const extraLines = cleanLines.slice(2);
    return {
      html: `
        <div class="beams-schedule">
          ${visible.map((line) => `<div class="beams-sched-line beams-mono" title="${escapeHtml(line)}">${escapeHtml(line)}</div>`).join("")}
        </div>
      `,
      extraLines
    };
  }

  function scheduleHtml(item) {
    return buildCardScheduleView(item).html;
  }

  function compactScheduleChips(item) {
    const grouped = new Map();
    for (const slot of Array.isArray(item.arrangeInfo) ? item.arrangeInfo : []) {
      const day = DAYS[Number(slot.weekDay)] || "";
      const start = Number(slot.startUnit);
      const end = Number(slot.endUnit);
      if (!day || !Number.isFinite(start) || !Number.isFinite(end)) continue;
      const dayIndex = Number(slot.weekDay);
      const group = grouped.get(day) || {
        day,
        dayIndex,
        ranges: [],
        details: []
      };
      group.ranges.push([Math.min(start, end), Math.max(start, end)]);
      const detail = scheduleSlotLine(slot);
      if (detail) group.details.push(detail);
      grouped.set(day, group);
    }

    const chips = [...grouped.values()].map((group) => {
      const ranges = mergeUnitRanges(group.ranges);
      const units = formatUnitRanges(ranges);
      return {
        label: units ? `${group.day} ${units}节` : group.day,
        title: uniqueValues(group.details).join("；") || group.day,
        sort: group.dayIndex * 100 + (ranges[0]?.[0] || 99)
      };
    });

    if (!chips.length && item.scheduleText) {
      for (const chip of compactScheduleChipsFromText(item.scheduleText)) chips.push(chip);
    }

    return chips.sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, "zh-Hans-CN"));
  }

  function mergeUnitRanges(ranges) {
    const sorted = ranges
      .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const [start, end] of sorted) {
      const last = merged[merged.length - 1];
      if (last && start <= last[1] + 1) {
        last[1] = Math.max(last[1], end);
      } else {
        merged.push([start, end]);
      }
    }
    return merged;
  }

  function formatUnitRanges(ranges) {
    return ranges.map(([start, end]) => start === end ? `${start}` : `${start}-${end}`).join("、");
  }

  function compactScheduleChipsFromText(text) {
    const chips = [];
    const seen = new Set();
    for (const part of scheduleSegmentsFromText(text)) {
      const day = part.match(/周[一二三四五六日]/)?.[0] || "";
      const units = part.match(/(\d+(?:-\d+)?)\s*节/)?.[1] || "";
      const label = day && units ? `${day} ${units}节` : shortenScheduleFallback(part);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      chips.push({ label, title: part, sort: scheduleTextSort(label) });
    }
    return chips;
  }

  function scheduleTextSort(label) {
    const dayIndex = DAYS.indexOf(label.match(/周[一二三四五六日]/)?.[0] || "");
    const start = Number(label.match(/(\d+)/)?.[1] || 99);
    return (dayIndex > 0 ? dayIndex : 9) * 100 + start;
  }

  function shortenScheduleFallback(text) {
    const value = cleanText(text);
    if (!value || /未安排|尚未排课|未排课/.test(value)) return value || "未安排时间";
    return value.length > 14 ? `${value.slice(0, 13)}…` : value;
  }

  function scheduleDetailLines(item) {
    const lines = Array.isArray(item.arrangeInfo) && item.arrangeInfo.length ?
      item.arrangeInfo.map(scheduleSlotLine).filter(Boolean) :
      scheduleSegmentsFromText(item.scheduleText);
    return uniqueValues(lines);
  }

  function scheduleSegmentsFromText(text) {
    const parts = asText(text).split(/[；;]/).map((line) => cleanText(line)).filter(Boolean);
    const result = [];
    let pendingWeeks = "";
    for (const part of parts) {
      if (isWeekOnlySchedulePart(part)) {
        pendingWeeks = part;
        continue;
      }
      const line = pendingWeeks && /周[一二三四五六日]/.test(part) ? `${pendingWeeks} ${part}` : part;
      result.push(line);
      pendingWeeks = "";
    }
    if (pendingWeeks) result.push(pendingWeeks);
    return result;
  }

  function isWeekOnlySchedulePart(value) {
    return /^(?:第?\s*)?\d+(?:-\d+)?\s*周(?:\s*[,，、]\s*\d+(?:-\d+)?\s*周)*$/.test(cleanText(value));
  }

  function originalActionHtml(action, index) {
    return `
      <button
        type="button"
        class="beams-origin-action ${escapeHtml(action.kind ? `is-${action.kind}` : "")}"
        data-action="origin"
        data-origin-index="${index}"
        data-origin-kind="${escapeHtml(action.kind || "")}"
        title="${escapeHtml(action.title || action.label)}"
        ${action.disabled ? "disabled" : ""}
      >${escapeHtml(action.label)}</button>
    `;
  }

  function courseActionHtml(item, appliedConflicts = conflictingAppliedLessons(item)) {
    const actions = [];
    if (item.elected || item.preElect) {
      actions.push({
        label: "退课",
        kind: "drop",
        className: "is-drop",
        title: "通过 EAMS 接口退课；若被规则拦截会显示 EAMS 返回原因",
        disabled: item.elected && item.withdrawable === false
      });
    }
    if (!item.elected && item.electable) {
      actions.push({
        label: "选课",
        kind: "enroll",
        className: `is-enroll${appliedConflicts.length ? " is-conflict-hint" : ""}`,
        title: appliedConflicts.length ?
          `当前与以下已选课程时间冲突，直接提交通常会被 EAMS 拒绝：${appliedConflicts.map((lesson) => `${lesson.no || lesson.code} ${lesson.name}`).join("；")}` :
          "通过 EAMS 接口选课；若被规则拦截会显示 EAMS 返回原因"
      });
    }
    actions.push({
      label: "大纲",
      kind: "detail",
      className: "is-detail",
      title: "打开 EAMS 课程详情/大纲"
    });
    const teacherUrl = teacherProfileUrl(item);
    if (teacherUrl) {
      actions.push({
        label: "教师简介",
        kind: "teacher",
        className: "is-teacher",
        title: "打开教师简介"
      });
    }

    return actions.map((action) => `
      <button
        type="button"
        class="beams-origin-action ${escapeHtml(action.className)}"
        data-action="origin"
        data-origin-kind="${escapeHtml(action.kind)}"
        title="${escapeHtml(action.title)}"
        ${action.disabled ? "disabled" : ""}
      >${escapeHtml(action.label)}</button>
    `).join("");
  }

  function highlight(text) {
    let html = escapeHtml(text);
    for (const token of tokenize(state.query).filter((item) => item.length >= 2).slice(0, 4)) {
      const escaped = escapeRegExp(token);
      html = html.replace(new RegExp(`(${escaped})`, "ig"), "<mark>$1</mark>");
    }
    return html;
  }

  function capacityText(item) {
    if (item.available === null) return "余量未知";
    const status = item.available > 0 ? `剩余 ${item.available} 位` : item.available === 0 ? "已满" : `超员 ${Math.abs(item.available)} 人`;
    return `${status}，已选 ${item.count} 人，上限 ${item.limit} 人`;
  }

  function capacityHtml(item) {
    if (item.available === null) {
      return `
        <div class="beams-capacity is-unknown">
          <strong>余量未知</strong>
          <span class="beams-mono">—</span>
        </div>
      `;
    }
    const status = item.available > 0 ? `余 ${item.available}` : item.available === 0 ? "已满" : `超员 ${Math.abs(item.available)}`;
    return `
      <div class="beams-capacity ${capacityClass(item)}">
        <strong><i class="beams-cap-dot" aria-hidden="true"></i>${escapeHtml(status)}</strong>
        <span class="beams-mono">${escapeHtml(item.count)}/${escapeHtml(item.limit)}</span>
      </div>
    `;
  }

  function creditText(item) {
    return item.credits ? `${formatPlainNumber(item.credits)} 学分` : "学分未知";
  }

  function creditHtml(item) {
    const value = item.credits ? formatPlainNumber(item.credits) : "?";
    return `<strong>${escapeHtml(value)}</strong><span>学分</span>`;
  }

  function formatPlainNumber(value) {
    return Number.isInteger(value) ? String(value) : String(value).replace(/\.0+$/, "");
  }

  function capacityClass(item) {
    if (item.available === null) return "is-unknown";
    if (item.available <= 0) return "is-full";
    if (item.available <= 3) return "is-tight";
    return "is-open";
  }

  function toggleFavorite(id) {
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    writeJson(FAVORITES_KEY, [...favorites]);
    render();
  }

  function normalizePlanStore(raw) {
    const fallback = currentWorkspaceStore([]);
    if (!raw || !Array.isArray(raw.plans) || !raw.plans.length) return fallback;
    const plans = raw.plans.slice(0, 8).map((plan, index) => {
      const fallbackName = index === 0 ? "方案一（主力）" : `备选方案 ${index + 1}`;
      const rawName = cleanText(plan.name);
      return {
        id: asText(plan.id) || `plan-${Date.now()}-${index}`,
        name: rawName && rawName !== "当前工作区" ? rawName : fallbackName,
        lessonIds: uniqueValues(Array.isArray(plan.lessonIds) ? plan.lessonIds : [])
      };
    });
    const active = plans.find((plan) => plan.id === raw.activeId) || plans[0];
    return {
      activeId: active.id,
      plans
    };
  }

  function currentWorkspaceStore(lessonIds = []) {
    return {
      activeId: "workspace",
      plans: [{ id: "workspace", name: "方案一（主力）", lessonIds: uniqueValues(lessonIds) }]
    };
  }

  function writePlanStore() {
    planStore = normalizePlanStore(planStore);
    writeJson(PLANS_KEY, planStore);
  }

  function activePlan() {
    planStore = normalizePlanStore(planStore);
    return planStore.plans.find((plan) => plan.id === planStore.activeId) || planStore.plans[0];
  }

  function switchActivePlan(planId) {
    if (!planId || planStore.activeId === planId) return;
    if (!planStore.plans.some((plan) => plan.id === planId)) return;
    planStore.activeId = planId;
    writePlanStore();
    pinnedTimetableBlockKey = "";
    pinnedTimetableOverflowGroups.clear();
    render();
    toast(`已切换至「${activePlan()?.name}」`);
  }

  function createNewPlan() {
    if (planStore.plans.length >= 8) {
      toast("最多支持 8 套备选方案");
      return;
    }
    const nextNum = planStore.plans.length + 1;
    const newPlan = {
      id: `plan-${Date.now()}`,
      name: `备选方案 ${nextNum}`,
      lessonIds: []
    };
    planStore.plans.push(newPlan);
    planStore.activeId = newPlan.id;
    writePlanStore();
    render();
    toast(`已新建「${newPlan.name}」`);
  }

  function renameCurrentPlan() {
    const plan = activePlan();
    if (!plan) return;
    openNativeModal({
      title: "重命名方案",
      bodyHtml: `
        <label class="beams-dialog-field">
          <span>方案名称</span>
          <input type="text" class="beams-dialog-input" data-modal-input="planName" maxlength="24" value="${escapeHtml(plan.name)}">
        </label>
      `,
      actionsHtml: `
        <button type="button" data-modal-action="cancel">取消</button>
        <button type="button" class="is-primary" data-modal-action="save">保存名称</button>
      `,
      initialFocusSelector: '[data-modal-input="planName"]',
      onAction: (action, { dialog, close }) => {
        if (action === "cancel") {
          close();
          return;
        }
        if (action === "save") {
          const val = cleanText(dialog.querySelector('[data-modal-input="planName"]')?.value || "");
          if (val) {
            plan.name = val.slice(0, 24);
            writePlanStore();
            render();
            toast(`已重命名为「${plan.name}」`);
          }
          close();
        }
      }
    });
  }

  async function deleteCurrentPlan() {
    if (planStore.plans.length <= 1) return;
    const plan = activePlan();
    if (!plan) return;
    const stagedCount = lessonsInPlan(plan).filter((item) => !isAppliedLesson(item)).length;
    if (stagedCount > 0) {
      const ok = await showSimpleConfirm({
        title: "删除备选方案",
        message: `方案「${plan.name}」包含 ${stagedCount} 门暂存课程，确认删除吗？（已选课程不受影响）`,
        proceedLabel: "删除方案",
        danger: true
      });
      if (!ok) return;
    }
    planStore.plans = planStore.plans.filter((item) => item.id !== plan.id);
    planStore.activeId = planStore.plans[0].id;
    writePlanStore();
    render();
    toast(`已删除方案「${plan.name}」`);
  }

  function activePlanLessonIds() {
    return new Set(lessonsInPlan().map((item) => item.id));
  }

  function lessonsInPlan(plan = activePlan()) {
    const ids = new Set(plan?.lessonIds || []);
    return lessons.filter((item) => ids.has(item.id) || isAppliedLesson(item));
  }

  async function clearActivePlan() {
    const plan = activePlan();
    if (!plan) return;
    const stagedCount = lessonsInPlan(plan).filter((item) => !isAppliedLesson(item)).length;
    if (stagedCount) {
      const confirmed = await showSimpleConfirm({
        title: "清空暂存课程",
        message: `将清空当前工作区的 ${stagedCount} 门本地暂存课程。已选课程不会退课。`,
        proceedLabel: "清空暂存"
      });
      if (!confirmed) return;
    }
    plan.lessonIds = [];
    writePlanStore();
    toast("已清空暂存课程；已选课程仍保留。");
    render();
  }

  function openNativeModal({ className = "", title = "", bodyHtml = "", actionsHtml = "", initialFocusSelector = "", onAction = null, onDismiss = null }) {
    closeActionConfirm();
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = document.createElement("dialog");
    const titleId = `${APP_ID}-modal-title`;
    dialog.id = `${APP_ID}-confirm`;
    dialog.className = `beams-dialog ${className}`.trim();
    dialog.setAttribute("aria-labelledby", titleId);
    dialog.innerHTML = `
      <div class="beams-confirm-head">
        <strong id="${titleId}">${escapeHtml(title)}</strong>
        <button type="button" class="beams-confirm-close" data-modal-action="dismiss" aria-label="关闭对话框" title="关闭">×</button>
      </div>
      <div class="beams-confirm-body">${bodyHtml}</div>
      <div class="beams-confirm-actions">${actionsHtml}</div>
    `;

    let closed = false;
    const cleanup = (fromCancel = false) => {
      if (closed) return;
      closed = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      if (previousFocus && previousFocus.isConnected) {
        try { previousFocus.focus({ preventScroll: true }); } catch {}
      }
      if (fromCancel && typeof onDismiss === "function") onDismiss();
    };

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      cleanup(true);
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.matches?.(".beams-dialog-input")) {
        event.preventDefault();
        const primary = dialog.querySelector(".beams-confirm-actions .is-primary");
        primary?.click();
      }
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        event.preventDefault();
        cleanup(true);
        return;
      }
      const actionEl = event.target.closest("[data-modal-action]");
      if (!actionEl) return;
      event.preventDefault();
      event.stopPropagation();
      const action = actionEl.dataset.modalAction;
      if (action === "dismiss") {
        cleanup(true);
        return;
      }
      if (typeof onAction === "function") {
        onAction(action, { dialog, close: () => cleanup(false) });
      }
    });

    document.body.appendChild(dialog);
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    const focusTarget = (initialFocusSelector && dialog.querySelector(initialFocusSelector)) ||
      dialog.querySelector(".beams-confirm-actions button") ||
      dialog.querySelector(".beams-confirm-close");
    focusTarget?.focus();
    return { dialog, close: () => cleanup(false) };
  }

  function showSimpleConfirm({ title, message, proceedLabel = "确认", cancelLabel = "取消", danger = false }) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (val, close) => {
        if (settled) return;
        settled = true;
        close?.();
        resolve(val);
      };
      openNativeModal({
        title: title || "确认操作",
        bodyHtml: `<p class="beams-confirm-summary">${escapeHtml(message || "确认继续？")}</p>`,
        actionsHtml: `
          <button type="button" data-modal-action="cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="${danger ? "is-danger" : "is-primary"}" data-modal-action="proceed">${escapeHtml(proceedLabel)}</button>
        `,
        initialFocusSelector: '[data-modal-action="cancel"]',
        onAction: (action, { close }) => {
          if (action === "cancel") done(false, close);
          if (action === "proceed") done(true, close);
        },
        onDismiss: () => done(false)
      });
    });
  }

  async function toggleLessonInActivePlan(id) {
    const plan = activePlan();
    if (!plan) return;
    const ids = new Set(plan.lessonIds);
    const currentItem = lessons.find((lesson) => lesson.id === id);
    if (currentItem && isAppliedLesson(currentItem)) {
      toast("这门课已经选上；如需移除请使用退课。");
      return;
    }
    if (ids.has(id)) {
      ids.delete(id);
      toast("已从工作区暂存移除。");
    } else {
      ids.add(id);
      toast("已加入工作区暂存。");
    }
    plan.lessonIds = [...ids];
    writePlanStore();
    render();
  }

  async function applyActivePlanToEams() {
    const plan = activePlan();
    if (!plan) return;
    const planLessons = lessonsInPlan(plan);
    const conflicts = planConflicts(planLessons);
    if (conflicts.length) {
      showActionResult(
        "工作区暂不能一键选课",
        `当前工作区仍有 ${conflicts.length} 组时间冲突。请先整理掉冲突的暂存课程；如果冲突来自已选课程，需要先退课或不要提交这门暂存课。`,
        "error"
      );
      return;
    }

    const targets = planLessons.filter((item) => !isAppliedLesson(item) && item.electable);
    const skipped = planLessons.filter((item) => !isAppliedLesson(item) && !item.electable);
    if (!targets.length) {
      showActionResult(
        "没有需要提交的课程",
        skipped.length ?
          `当前工作区没有可直接选课的暂存课程。不可选课程：${skipped.map((item) => `${item.no || item.code} ${item.name}`).join("；")}` :
          "当前工作区里的课程都已经选上，或没有需要提交的暂存课程。",
        "info"
      );
      return;
    }

    if (skipped.length) toast(`将跳过 ${skipped.length} 门当前不可选的暂存课程。`);
    await runPlanEnrollments(plan, targets);
  }

  async function runPlanEnrollments(plan, targets) {
    const button = panel?.querySelector('[data-action="applyPlan"]');
    if (button) {
      button.disabled = true;
      button.classList.add("is-loading");
      button.textContent = "选课中...";
    }

    const results = [];
    try {
      for (let index = 0; index < targets.length; index += 1) {
        const item = targets[index];
        toast(`正在提交 ${index + 1}/${targets.length}：${item.no || item.name}`);
        const ok = await triggerApiAction(item, "enroll", { suppressRefresh: true, suppressToast: true, suppressResultDialog: true });
        results.push({ item, ok });
        await delay(420);
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.classList.remove("is-loading");
        button.textContent = "按工作区选课";
      }
    }

    const succeeded = results.filter((result) => result.ok).length;
    const failed = results.filter((result) => !result.ok).map((result) => result.item);
    showActionResult(
      "按工作区选课已完成",
      [
        `当前工作区：已提交 ${succeeded}/${targets.length} 门。`,
        failed.length ? `未完成：${failed.map((item) => `${item.no || item.code} ${item.name}`).join("；")}` : "",
        "页面将刷新以同步 EAMS 最新状态。"
      ].filter(Boolean).join("\n"),
      failed.length ? "error" : "info"
    );
    setTimeout(refreshLessons, 1200);
  }

  function planConflicts(planLessons = lessonsInPlan()) {
    const pairs = [];
    for (let i = 0; i < planLessons.length; i += 1) {
      for (let j = i + 1; j < planLessons.length; j += 1) {
        if (schedulesOverlap(planLessons[i].arrangeInfo, planLessons[j].arrangeInfo)) pairs.push([planLessons[i], planLessons[j]]);
      }
    }
    return pairs;
  }

  function hasSandboxConflict(item) {
    if (!activePlanLessonIds().has(item.id)) return false;
    return lessonsInPlan().some((selected) => selected.id !== item.id && schedulesOverlap(item.arrangeInfo, selected.arrangeInfo));
  }

  async function locateOriginalRow(id) {
    const item = lessons.find((lesson) => lesson.id === id);
    const row = item ? await ensureOriginalRow(item) : null;
    flashOriginalRow(row);
  }

  function focusLessonCard(id) {
    if (!panel || !id) return;
    let card = panel.querySelector(`.beams-card[data-lesson-id="${cssEscape(id)}"]`);
    if (!card) {
      const item = lessonById(id);
      if (!item) {
        toast("当前列表里没有找到这门课。");
        return;
      }
      clearFilters();
      card = panel.querySelector(`.beams-card[data-lesson-id="${cssEscape(id)}"]`);
      if (!card) {
        toast(`未能在列表展示 ${item.name || item.no || item.code}`);
        return;
      }
      toast(`已清除筛选并定位到：${item.name || item.no || item.code}`);
    }

    const listNode = panel.querySelector('[data-role="list"]');
    if (listNode?.contains(card)) {
      const listRect = listNode.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const targetTop = listNode.scrollTop + (cardRect.top - listRect.top) - Math.max(0, (listRect.height - cardRect.height) / 2);
      listNode.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    } else {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    card.classList.remove("is-linked-focus");
    void card.offsetWidth;
    card.classList.add("is-linked-focus");
    setTimeout(() => card.classList.remove("is-linked-focus"), 1600);
  }

  function flashOriginalRow(row) {
    if (!row) {
      toast("没有找到原页面中的对应行。");
      return;
    }
    revealLegacyRow(row);
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.classList.add("better-eams-flash");
    setTimeout(() => row.classList.remove("better-eams-flash"), 1800);
  }

  function revealLegacyRow(row) {
    const hiddenHost = row.closest(".better-eams-legacy-hidden");
    if (!hiddenHost) return;
    hiddenHost.classList.add("better-eams-locate-reveal");
    setTimeout(() => hiddenHost.classList.remove("better-eams-locate-reveal"), 8000);
  }

  async function triggerOriginalAction(id, originIndex, requestedKind) {
    const item = lessons.find((lesson) => lesson.id === id);
    if (!item) return;

    if (requestedKind === "detail") {
      if (openDirectSyllabus(item)) return;
      if (await openOriginalDetailAction(item, originIndex)) return;
      toast("没有检测到课程详情入口。");
      return;
    }
    if (requestedKind === "teacher") {
      openTeacherProfile(item);
      return;
    }

    if (/enroll|drop/.test(requestedKind || "")) {
      await confirmCourseMutation(item, requestedKind, () => triggerApiAction(item, requestedKind));
      return;
    }

    toast("这个操作暂时没有 BetterEAMS 接管实现。");
  }

  async function confirmCourseMutation(item, kind, runAction) {
    const key = `${kind}:${item.id}`;
    if (pendingMutations.has(key)) {
      toast(`${actionKindName(kind)}请求还在处理中。`);
      return false;
    }

    if (kind !== "enroll") {
      const confirmed = await showActionConfirm(item, kind);
      if (!confirmed) {
        toast(`已取消${actionKindName(kind)}。`);
        return false;
      }
    }

    pendingMutations.add(key);
    setMutationButtonsDisabled(item.id, kind, true);
    beginActionCapture(item, kind);
    try {
      return await runAction();
    } finally {
      pendingMutations.delete(key);
      setMutationButtonsDisabled(item.id, kind, false);
    }
  }

  function setMutationButtonsDisabled(id, kind, disabled) {
    const selector = `#${APP_ID}-panel [data-lesson-id="${cssEscape(id)}"] [data-origin-kind="${cssEscape(kind)}"]`;
    for (const button of document.querySelectorAll(selector)) {
      button.disabled = disabled;
      button.classList.toggle("is-loading", disabled);
    }
  }

  function showActionConfirm(item, kind) {
    const actionName = actionKindName(kind);
    const isDrop = kind === "drop";
    return new Promise((resolve) => {
      let settled = false;
      const done = (val, close) => {
        if (settled) return;
        settled = true;
        close?.();
        resolve(val);
      };
      openNativeModal({
        title: `确认${actionName}`,
        bodyHtml: `
          <p class="beams-confirm-summary">${escapeHtml(isDrop ? "退课会从当前已选课程中移除这门课。" : "选课会向 EAMS 提交这门课。")}</p>
          <dl>
            <div><dt>课程</dt><dd>${escapeHtml(item.name || "未命名课程")}</dd></div>
            <div><dt>课号</dt><dd class="beams-mono">${escapeHtml(item.no || item.code || item.id)}</dd></div>
            <div><dt>教师</dt><dd>${escapeHtml(item.teachers.join("、") || "未标明教师")}</dd></div>
            <div><dt>时间</dt><dd>${escapeHtml(item.scheduleText || "未安排时间地点")}</dd></div>
          </dl>
        `,
        actionsHtml: `
          <button type="button" data-modal-action="cancel">取消</button>
          <button type="button" class="${isDrop ? "is-danger" : "is-primary"}" data-modal-action="proceed">确认${escapeHtml(actionName)}</button>
        `,
        initialFocusSelector: '[data-modal-action="cancel"]',
        onAction: (action, { close }) => {
          if (action === "cancel") done(false, close);
          if (action === "proceed") done(true, close);
        },
        onDismiss: () => done(false)
      });
    });
  }

  function closeActionConfirm() {
    const node = document.getElementById(`${APP_ID}-confirm`);
    if (node) {
      if (node.open && typeof node.close === "function") node.close();
      node.remove();
    }
  }

  function showActionResult(title, message, tone = "info") {
    const recoverable = isElectionMainPage() && /参数非法|入口|连接中断|登录状态|重新登录|会话|轮次|未开放|不在.*时间|通用错误页/.test(message);
    openNativeModal({
      className: `beams-result-dialog is-${tone}`,
      title,
      bodyHtml: `<p class="beams-result-message">${escapeHtml(message)}</p>`,
      actionsHtml: `
        ${recoverable ? '<button type="button" data-modal-action="portal">准备页</button>' : ""}
        ${recoverable ? '<button type="button" data-modal-action="freshEnter">重新读入口</button>' : ""}
        <button type="button" data-modal-action="refresh">刷新页面</button>
        <button type="button" class="is-primary" data-modal-action="close">知道了</button>
      `,
      initialFocusSelector: '[data-modal-action="close"]',
      onAction: (action, { dialog, close }) => {
        if (action === "close") close();
        if (action === "refresh") location.reload();
        if (action === "portal") location.assign(electionPortalUrl());
        if (action === "freshEnter") refreshPortalEntryAndEnter(dialog);
      }
    });
  }

  function openDirectSyllabus(item) {
    const lessonId = numericLessonId(item);

    const raw = item.raw || {};
    const isGraduate = String(raw.courseEducationId || raw.courseEducationName || "").includes("3") ||
      /研究生/.test(asText(raw.courseEducationName || item.courseMoldName));
    let url;
    const direct = [item.syllabusUrl, raw.syllabusUrl].map(asText).find((value) => /^https?:\/\//i.test(value));
    if (direct) {
      url = direct;
    } else if (isGraduate && raw.strSemester && item.no) {
      url = `https://graduate.shanghaitech.edu.cn/gsapp/sys/kcglapp/public/jxdg_shtech/info.html?bjdm=${encodeURIComponent(`${raw.strSemester}${item.no}`)}`;
    } else if (lessonId) {
      url = localizedEamsUrl(`/eams/stdElectCourse!syllabusInfo.action?syllabusInfoLessonId=${encodeURIComponent(lessonId)}`);
    }
    if (!url) return false;

    window.open(localizedEamsUrl(url), "_blank", "noopener");
    toast(`已打开 ${item.no || item.name} 的课程详情/大纲。`);
    return true;
  }

  async function openOriginalDetailAction(item, originIndex) {
    const row = await ensureOriginalRow(item);
    if (!row) return false;

    const headers = headersForRow(row);
    const actions = collectOriginalActions(item);
    const parsedIndex = Number(originIndex);
    const indexedAction = Number.isInteger(parsedIndex) && parsedIndex >= 0 ? actions[parsedIndex] : null;
    const fallbackActions = actions.filter((action) => action.kind === "detail" || action.kind === "view");
    const nameColumnActions = actions.filter((action) => /课程名称|名称|Course\s*Title|Course\s*Name/i.test(headers[action.cellIndex] || ""));
    const candidates = [indexedAction, ...fallbackActions, ...nameColumnActions].filter(Boolean);
    const seen = new Set();

    for (const action of candidates) {
      const signature = action.element;
      if (!signature || seen.has(signature)) continue;
      seen.add(signature);
      if (openOriginalActionElement(action.element)) {
        toast(`已打开 ${item.no || item.name} 的课程详情。`);
        return true;
      }
    }
    return false;
  }

  function openOriginalActionElement(element) {
    if (!element) return false;
    const url = navigableUrlFromElement(element);
    if (url) {
      window.open(url, "_blank", "noopener");
      return true;
    }
    activateElement(element);
    return true;
  }

  function openTeacherProfile(item) {
    const url = teacherProfileUrl(item);
    if (!url) {
      toast("没有检测到教师简介链接。");
      return true;
    }
    window.open(localizedEamsUrl(url), "_blank", "noopener");
    toast(`已打开 ${item.teachers[0] || item.name} 的教师简介。`);
    return true;
  }

  function teacherProfileUrl(item) {
    if (Object.prototype.hasOwnProperty.call(item, "__teacherProfileUrl")) return item.__teacherProfileUrl;
    const raw = item.raw || {};
    const direct = [
      item.teacherProfileUrl,
      raw.teacherUrl,
      raw.teacherHomePage,
      raw.teacherHomepage,
      raw.teacherProfileUrl,
      raw.teacherIntroUrl,
      raw.teacherLink
    ].map(asText).find((value) => /^https?:\/\//i.test(value));
    if (direct) {
      item.__teacherProfileUrl = direct;
      return direct;
    }

    const row = findCurrentOriginalRow(item);
    const link = row ? [...row.querySelectorAll("a[href], a[onclick]")].find((anchor) => {
      const href = anchor.getAttribute("href") || "";
      const text = cleanText(anchor.textContent || anchor.title || "");
      const onclick = anchor.getAttribute("onclick") || "";
      return isTeacherLinkCandidate(item, text, href, onclick);
    }) : null;
    item.__teacherProfileUrl = link ? teacherUrlFromElement(link) : "";
    return item.__teacherProfileUrl;
  }

  function isTeacherLinkCandidate(item, text, href, onclick) {
    const combined = `${text} ${href} ${onclick}`;
    const looksLikeTeacher = item.teachers.some((name) => name && text.includes(name)) ||
      /教师|老师|简介|teacher|faculty/i.test(combined);
    return looksLikeTeacher && (/^https?:\/\//i.test(href) || /teacherInfo\.action/i.test(onclick + href));
  }

  function teacherUrlFromElement(element) {
    const href = element.getAttribute("href") || "";
    if (/^https?:\/\//i.test(href)) return element.href;

    const onclick = element.getAttribute("onclick") || "";
    return actionUrlFromElement({ href, onclick }, /teacherInfo\.action/i);
  }

  function normalizeNavigableUrl(pathOrUrl) {
    const value = asText(pathOrUrl).replace(/&amp;/g, "&").trim();
    if (!value || value === "#" || /^javascript:/i.test(value)) return "";
    if (/^https?:\/\//i.test(value)) return value;
    if (/^[\w-]+(?:![\w-]+)?\.action(?:[?#]|$)/i.test(value)) return `/eams/${value}`;
    return value;
  }

  function navigableUrlFromElement(elementOrParts) {
    const href = typeof elementOrParts.getAttribute === "function" ? elementOrParts.getAttribute("href") || "" : elementOrParts.href || "";
    const normalizedHref = normalizeNavigableUrl(href);
    if (normalizedHref) return localizedEamsUrl(normalizedHref);

    const onclick = typeof elementOrParts.getAttribute === "function" ? elementOrParts.getAttribute("onclick") || "" : elementOrParts.onclick || "";
    const match = onclick.match(/["']([^"']*(?:\/eams\/|\.action(?:\?|['"]|$)|graduate\.shanghaitech\.edu\.cn)[^"']*)["']/i);
    return match ? localizedEamsUrl(normalizeNavigableUrl(match[1])) : "";
  }

  function actionUrlFromElement(elementOrParts, pattern) {
    const href = typeof elementOrParts.getAttribute === "function" ? elementOrParts.getAttribute("href") || "" : elementOrParts.href || "";
    if (/^https?:\/\//i.test(href) && pattern.test(href)) return new URL(href, location.href).href;

    const onclick = typeof elementOrParts.getAttribute === "function" ? elementOrParts.getAttribute("onclick") || "" : elementOrParts.onclick || "";
    const match = onclick.match(/["']([^"']+)["']/g)?.map((value) => value.slice(1, -1)).find((value) => pattern.test(value)) ||
      (pattern.test(href) ? href : "");
    return match ? localizedEamsUrl(normalizeNavigableUrl(match)) : "";
  }

  async function triggerApiAction(item, kind, options = {}) {
    if (/enroll|drop/.test(kind || "")) {
      const nativeResult = await triggerNativeBatchAction(item, kind, options);
      if (nativeResult !== null) return nativeResult;
    }

    const candidates = apiTemplates
      .filter((template) => template.kind === kind)
      .sort((a, b) => (b.at || 0) - (a.at || 0));
    for (const template of candidates) {
      const request = materializeApiRequest(template, item);
      if (!request || !isEamsRequest(request.url)) continue;
      try {
        const response = await fetch(request.url, {
          method: request.method || "GET",
          headers: request.headers || {},
          body: request.body || undefined,
          credentials: "include"
        });
        const text = await response.text().catch(() => "");
        const problem = responseProblemText(text);
        if (!response.ok || problem) {
          console.warn("[BetterEAMS] API action failed, falling back.", response.status, text.slice(0, 500));
          if (problem && !options.suppressResultDialog) showActionResult("EAMS 没有完成操作", problem, "error");
          continue;
        }
        if (!options.suppressToast) toast(`EAMS 接口已处理${actionKindName(kind)}。`);
        if (!options.suppressRefresh) setTimeout(refreshLessons, 1200);
        return true;
      } catch (error) {
        console.warn("[BetterEAMS] API action failed, falling back.", error);
      }
    }
    if (!options.suppressToast) toast(`暂时无法通过 EAMS 接口${actionKindName(kind)} ${item.no || item.name}。`);
    return false;
  }

  async function triggerNativeBatchAction(item, kind, options = {}) {
    const profileId = currentElectionProfileId();
    const lessonId = numericLessonId(item);
    if (!profileId || !lessonId) return null;

    const isEnroll = kind === "enroll";
    const params = new URLSearchParams();
    params.set("profileId", profileId);
    params.set("optype", isEnroll ? "true" : "false");
    params.set("operator0", isEnroll ? `${lessonId}:true:0` : `${lessonId}:false`);

    const url = new URL("/eams/stdElectCourse!batchOperator.action", location.origin);
    url.search = params.toString();

    try {
      const response = await fetch(url.href, {
        method: "GET",
        credentials: "include",
        headers: {
          "Accept": "text/html, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest"
        }
      });
      const text = await response.text().catch(() => "");
      recordApiRequest({
        type: "fetch",
        method: "GET",
        url: url.href,
        headers: {
          "Accept": "text/html, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest"
        },
        status: response.status,
        responseText: text.slice(0, 800)
      });
      const problem = responseProblemText(text);
      if (!response.ok || problem) {
        console.warn("[BetterEAMS] Native batch API needs fallback.", response.status, text.slice(0, 800));
        if (!options.suppressResultDialog) showActionResult("EAMS 没有完成操作", problem || "EAMS 接口没有直接完成。", "error");
        return false;
      }

      if (!options.suppressToast) toast(resultToastText(kind, text));
      if (!options.suppressRefresh) setTimeout(() => location.reload(), 900);
      return true;
    } catch (error) {
      console.warn("[BetterEAMS] Native batch API failed, falling back.", error);
      if (!options.suppressToast) toast("EAMS 接口请求失败，请刷新后重试。");
      return false;
    }
  }

  function currentElectionProfileId() {
    const fromUrl = new URLSearchParams(location.search).get("electionProfile.id") ||
      new URLSearchParams(location.search).get("profileId");
    if (fromUrl) return fromUrl;

    const scripts = [...document.scripts].map((script) => script.textContent || "").join("\n");
    const match = scripts.match(/initStdElectCourseDefaultPage[\s\S]{0,300}?,\s*(\d{3,})\s*,/);
    return match ? match[1] : "";
  }

  function responseProblemText(text) {
    const sample = cleanProblemText(text).slice(0, 1200);
    if (!sample) return "";
    if (/验证码|滑块|拼图|verify|captcha/i.test(sample)) return "EAMS 需要验证码验证，请刷新页面后在原系统完成验证。";
    if (/出错了|Error happened/i.test(sample)) return "EAMS 返回通用错误页。通常是旧入口参数、会话中断或选课轮次状态变化。";
    if (/参数非法|非法参数/i.test(sample)) return "EAMS 返回“参数非法”。通常是从旧准备页进入，入口链接里的选课轮次参数已经过期。";
    if (/连接中断|系统连接中断|服务器连接中断|connection.*(?:lost|closed|interrupted)/i.test(sample)) return "EAMS 连接中断。通常是会话过期、入口页停留太久，或 EAMS 后端短暂断开。";
    if (/请重新登录|重新登录|登录超时|会话.*(?:失效|过期)|session.*(?:expired|timeout)/i.test(sample)) return "EAMS 登录状态可能已失效，请重新登录后再试。";
    if (/不在选课时间|选课.*未开放|未到选课时间|轮次.*未开放/i.test(sample)) return "当前不在 EAMS 允许选课的时间窗口。";
    const conflict = sample.match(/([^。！？]*(?:选课|退课)?失败[:：]\s*与以下课程冲突[:：]\s*[^。！？]*)/i)?.[1];
    if (conflict) return polishProblemText(conflict).slice(0, 260);
    const sentence = sample.match(/([^。！？\n]*(?:失败|错误|冲突|不能|不允许|已满|不存在|非法|参数|连接中断|请重新登录|登录|会话|已经选过|未选过|不在选课时间|不在退课时间|未开放|轮次|上限|超过|限制已达)[^。！？\n]*)/i)?.[1];
    if (sentence) return polishProblemText(sentence).slice(0, 260);
    if (/exception|error/i.test(sample)) return "EAMS 接口返回异常，请刷新后重试。";
    return "";
  }

  function cleanProblemText(value) {
    let source = asText(value)
      .replace(/<script[\s\S]*?(?:参数非法|非法参数|连接中断|请重新登录|不在选课时间|未开放|失败|错误)[\s\S]*?<\/script>/gi, (script) => ` ${script.replace(/<[^>]*>/g, " ")} `)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:dd|div|td|tr|p)>/gi, "\n")
      .replace(/<dd[^>]*>/gi, " ");
    try {
      source = new DOMParser().parseFromString(source, "text/html").body.textContent || source;
    } catch (_) {
      source = source.replace(/<[^>]*>/g, " ");
    }
    return polishProblemText(source);
  }

  function polishProblemText(value) {
    return cleanText(value)
      .replace(/\s*([:：])\s*/g, "：")
      .replace(/\s*([,，;；])\s*/g, "$1")
      .replace(/选课\s+失败/g, "选课失败")
      .replace(/退课\s+失败/g, "退课失败")
      .replace(/参数\s+非法/g, "参数非法")
      .replace(/连接\s+中断/g, "连接中断")
      .replace(/与以下课程冲突\s*：\s*/g, "与以下课程冲突：")
      .replace(/\s+(?=[《\[])/g, "")
      .replace(/(?:timeElapsed|window\.electCourseTable|preElect|defaultElected|elected|jQuery|function\s+\w+|var\s+\w+).*/i, "")
      .trim();
  }

  function resultToastText(kind, text) {
    const sample = cleanText(text).slice(0, 180);
    const match = sample.match(/([^。！？\n]*(成功|完成)[^。！？\n]*[。！？]?)/);
    if (match) return match[1];
    return `EAMS 接口已处理${actionKindName(kind)}。`;
  }

  function refreshNativeCourseTable() {
    const pageWindow = getPageWindow();
    try {
      if (pageWindow.electCourseTable && typeof pageWindow.electCourseTable.init === "function") {
        pageWindow.electCourseTable.init();
      }
    } catch (error) {
      console.warn("[BetterEAMS] Failed to refresh native EAMS table.", error);
    }
  }

  function materializeApiRequest(template, item) {
    const source = template.source || {};
    const target = lessonIdentity(item);
    const request = template.request || {};
    let url = request.url || "";
    let body = request.body || "";
    for (const [from, to] of replacementPairs(source, target)) {
      url = replaceEvery(url, from, to);
      body = replaceEvery(body, from, to);
    }
    return {
      url,
      method: request.method || "GET",
      headers: sanitizeHeaders(request.headers || {}),
      body
    };
  }

  function replacementPairs(source, target) {
    const pairs = [];
    for (const key of ["id", "rawId", "lessonId", "no", "code", "name"]) {
      if (!source[key] || !target[key] || source[key] === target[key]) continue;
      pairs.push([source[key], target[key]]);
      pairs.push([encodeURIComponent(source[key]), encodeURIComponent(target[key])]);
    }
    return pairs;
  }

  function replaceEvery(value, from, to) {
    if (!value || !from) return value;
    return String(value).split(String(from)).join(String(to));
  }

  function numericLessonId(item) {
    const values = [
      item.rawId,
      item.lessonId,
      item.raw?.id,
      item.raw?.lessonId,
      item.id
    ].map(asText);
    return values.find((value) => /^\d+$/.test(value)) || "";
  }

  async function ensureOriginalRow(item) {
    const current = findCurrentOriginalRow(item);
    if (current) return current;

    toast(`正在跨页定位 ${item.no || item.code || item.name}...`);
    const searched = await searchOriginalTable(item);
    if (searched) return searched;

    const paged = await scanOriginalPages(item);
    if (paged) return paged;

    return null;
  }

  function findCurrentOriginalRow(item) {
    const existing = rowIndex.get(item.id) || item.row;
    if (existing && document.contains(existing) && rowMatchesItem(existing, item)) {
      rowIndex.set(item.id, existing);
      item.row = existing;
      return existing;
    }

    const rows = [...document.querySelectorAll("tr")].filter((row) => row.children.length >= 3);
    const row = rows.find((candidate) => rowMatchesItem(candidate, item));
    if (row) {
      row.dataset.betterEamsLessonId = item.id;
      rowIndex.set(item.id, row);
      item.row = row;
    }
    return row || null;
  }

  function rowMatchesItem(row, item) {
    const text = normalizeSearchText(row.textContent || "");
    const no = normalizeSearchText(item.no);
    const code = normalizeSearchText(item.code);
    const name = normalizeSearchText(item.name);
    if (no && text.includes(no)) return true;
    return Boolean(code && name && text.includes(code) && text.includes(name));
  }

  async function searchOriginalTable(item) {
    const controls = courseSearchControls();
    if (!controls) return null;

    for (const input of controls.clearInputs) {
      input.value = "";
      dispatchInputEvents(input);
    }

    const targetInput = controls.inputs.no || controls.inputs.code || controls.inputs.name;
    if (!targetInput) return null;
    targetInput.value = controls.inputs.no ? item.no : controls.inputs.code ? item.code : item.name;
    dispatchInputEvents(targetInput);
    activateElement(controls.submit);
    const row = await waitForOriginalRow(item, 3500);
    if (row) {
      scheduleOriginalSearchReset(controls);
      return row;
    }

    const signature = originalRowsSignature();
    resetOriginalSearchControls(controls);
    await waitForOriginalRowsChange(signature, 2500);
    return null;
  }

  function scheduleOriginalSearchReset(controls) {
    window.clearTimeout(originalSearchResetTimer);
    const managedValues = controls.clearInputs.map((input) => ({ input, value: input.value }));
    originalSearchResetTimer = window.setTimeout(async () => {
      const userChanged = managedValues.some(({ input, value }) => document.contains(input) && input.value !== value);
      if (userChanged) return;
      const signature = originalRowsSignature();
      resetOriginalSearchControls(controls);
      await waitForOriginalRowsChange(signature, 2500);
      refreshLessons();
    }, 8500);
  }

  function resetOriginalSearchControls(controls) {
    for (const input of controls.clearInputs) {
      if (!document.contains(input)) continue;
      input.value = "";
      dispatchInputEvents(input);
    }
    if (controls.submit && document.contains(controls.submit)) activateElement(controls.submit);
  }

  function courseSearchControls() {
    const grid = gridCourseSearchControls();
    if (grid) return grid;

    const tables = [...document.querySelectorAll("table")];
    for (const table of tables) {
      const text = cleanText(table.textContent);
      if (!/课程序号|课程代码|课程名称/.test(text) || !/操作|课程安排|已选\/上限/.test(text)) continue;
      const rows = [...table.querySelectorAll("tr")];
      const filterRow = rows.find((row) => row.querySelector("input") && /课程序号|课程代码|课程名称/.test(cleanText(row.textContent)));
      if (!filterRow) continue;

      const inputs = {};
      for (const cell of [...filterRow.children]) {
        const input = cell.querySelector("input[type='text'], input:not([type]), textarea");
        if (!input) continue;
        const label = cleanText(cell.textContent);
        if (/课程序号|教学班|课号/.test(label)) inputs.no = input;
        else if (/课程代码|课程号|代码/.test(label)) inputs.code = input;
        else if (/课程名称|名称/.test(label)) inputs.name = input;
      }

      const submit = filterRow.querySelector("button, input[type='button'], input[type='submit'], input[type='image']") ||
        table.querySelector("button, input[type='button'], input[type='submit'], input[type='image']");
      if ((inputs.no || inputs.code || inputs.name) && submit) {
        return { table, filterRow, inputs, submit, clearInputs: Object.values(inputs) };
      }
    }
    return null;
  }

  function gridCourseSearchControls() {
    const scopes = [
      document.querySelector("#electableLessonList"),
      document.querySelector("#electedLessonList"),
      ...document.querySelectorAll(".gridtable")
    ].filter(Boolean);

    for (const scope of [...new Set(scopes)]) {
      const inputs = {};
      const clearInputs = [...scope.querySelectorAll("input[type='text'], input:not([type]), textarea")];
      for (const input of clearInputs) {
        const name = input.getAttribute("name") || "";
        if (/lesson\.no$/i.test(name) || /\.no$/i.test(name)) inputs.no = input;
        else if (/course\.code$/i.test(name) || /\.code$/i.test(name)) inputs.code = input;
        else if (/course\.name$/i.test(name) || /\.name$/i.test(name)) inputs.name = input;
      }

      const submit = scope.querySelector("input.grid-filter-submit, input[type='submit'], button[type='submit'], button");
      if ((inputs.no || inputs.code || inputs.name) && submit) {
        return { table: scope, filterRow: scope, inputs, submit, clearInputs };
      }
    }
    return null;
  }

  async function scanOriginalPages(item) {
    const visited = new Set();
    for (let i = 0; i < 6; i += 1) {
      const row = findCurrentOriginalRow(item);
      if (row) return row;

      const signature = originalRowsSignature();
      if (visited.has(signature)) return null;
      visited.add(signature);

      const next = nextPageControl();
      if (!next) return null;
      activateElement(next);
      await waitForOriginalRowsChange(signature, 2500);
    }
    return findCurrentOriginalRow(item);
  }

  function nextPageControl() {
    const candidates = [...document.querySelectorAll("a, button, input[type='button'], input[type='submit']")]
      .filter((element) => !element.closest(`#${APP_ID}-panel`) && !isDisabledElement(element));
    const numbered = candidates
      .filter((element) => /\bpgButton\b/.test(element.className || ""))
      .map((element) => ({ element, page: Number(cleanText(element.textContent || element.value || "")), active: /\bpgButtonHover\b/.test(element.className || "") }))
      .filter((item) => Number.isFinite(item.page) && item.page > 0)
      .sort((a, b) => a.page - b.page);
    const active = numbered.find((item) => item.active);
    if (active) {
      const next = numbered.find((item) => item.page > active.page);
      if (next) return next.element;
    }

    return candidates.find((element) => {
      const text = cleanText(element.textContent || element.value || element.title || element.getAttribute("aria-label") || "");
      return /^(下一页|下页|后页|Next|>)$/i.test(text) || /下一页|下页|nextPage|page\.next/i.test(element.getAttribute("onclick") || element.getAttribute("href") || "");
    }) || null;
  }

  function waitForOriginalRow(item, timeout) {
    return waitUntil(() => findCurrentOriginalRow(item), timeout);
  }

  function waitForPageSignatureChange(oldSignature, timeout) {
    return waitUntil(() => pageSignature() !== oldSignature, timeout);
  }

  function waitForOriginalRowsChange(oldSignature, timeout) {
    return waitUntil(() => originalRowsSignature() !== oldSignature, timeout);
  }

  function waitUntil(check, timeout) {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        const result = check();
        if (result) {
          resolve(result);
        } else if (Date.now() - start >= timeout) {
          resolve(null);
        } else {
          setTimeout(tick, 120);
        }
      };
      tick();
    });
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function dispatchInputEvents(input) {
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function activateElement(element) {
    if (!element) return;
    if (typeof element.click === "function") {
      element.click();
      return;
    }
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }

  function isDisabledElement(element) {
    return Boolean(element.disabled || element.getAttribute("aria-disabled") === "true" || /disabled/.test(element.className || ""));
  }

  function actionKindName(kind) {
    return ({
      enroll: "选课",
      drop: "退课",
      detail: "课程详情/大纲",
      teacher: "教师简介"
    })[kind] || "操作";
  }

  function installRequestRecorder() {
    const targets = [window, getPageWindow()].filter(Boolean);
    for (const target of [...new Set(targets)]) {
      installFetchRecorder(target);
      installXhrRecorder(target);
    }
    document.addEventListener("submit", (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      recordApiRequest({
        type: "form",
        method: (form.method || "GET").toUpperCase(),
        url: new URL(form.action || location.href, location.href).href,
        body: serializeForm(form),
        headers: {}
      });
    }, true);
  }

  function installFetchRecorder(targetWindow) {
    const originalFetch = targetWindow.fetch;
    if (typeof originalFetch !== "function") return;
    if (originalFetch.__betterEamsRecorder) return;

    const wrappedFetch = function betterEamsFetch(input, init = {}) {
      const request = normalizeFetchRequest(input, init, targetWindow);
      const promise = originalFetch.apply(this, arguments);
      if (request) {
        promise.then((response) => {
          response.clone().text().then((text) => {
            recordApiRequest({ ...request, status: response.status, responseText: text.slice(0, 800) });
          }).catch(() => recordApiRequest({ ...request, status: response.status }));
        }).catch(() => recordApiRequest(request));
      }
      return promise;
    };
    wrappedFetch.__betterEamsRecorder = true;
    targetWindow.fetch = wrappedFetch;
  }

  function installXhrRecorder(targetWindow) {
    const Xhr = targetWindow.XMLHttpRequest;
    if (!Xhr?.prototype || Xhr.prototype.__betterEamsRecorder) return;

    const originalOpen = Xhr.prototype.open;
    const originalSetRequestHeader = Xhr.prototype.setRequestHeader;
    const originalSend = Xhr.prototype.send;

    Xhr.prototype.open = function betterEamsOpen(method, url) {
      this.__betterEamsRequest = {
        type: "xhr",
        method: asText(method || "GET").toUpperCase(),
        url: new URL(asText(url), location.href).href,
        headers: {}
      };
      return originalOpen.apply(this, arguments);
    };

    Xhr.prototype.setRequestHeader = function betterEamsHeader(name, value) {
      if (this.__betterEamsRequest) this.__betterEamsRequest.headers[name] = value;
      return originalSetRequestHeader.apply(this, arguments);
    };

    Xhr.prototype.send = function betterEamsSend(body) {
      if (this.__betterEamsRequest) {
        this.__betterEamsRequest.body = serializeRequestBody(body);
        this.addEventListener("loadend", () => {
          recordApiRequest({
            ...this.__betterEamsRequest,
            status: this.status,
            responseText: asText(this.responseText).slice(0, 800)
          });
        });
      }
      return originalSend.apply(this, arguments);
    };
    Xhr.prototype.__betterEamsRecorder = true;
  }

  function normalizeFetchRequest(input, init, targetWindow = window) {
    try {
      const RequestCtor = targetWindow.Request || window.Request;
      const request = RequestCtor && input instanceof RequestCtor ? input :
        input && typeof input === "object" && "url" in input ? input : null;
      const url = request ? request.url : new URL(asText(input), location.href).href;
      return {
        type: "fetch",
        method: asText(init.method || request?.method || "GET").toUpperCase(),
        url,
        headers: headersToObject(init.headers || request?.headers),
        body: serializeRequestBody(init.body)
      };
    } catch (_) {
      return null;
    }
  }

  function beginActionCapture(item, kind) {
    activeCapture = {
      at: Date.now(),
      kind: kind || "operation",
      source: lessonIdentity(item)
    };
    setTimeout(() => {
      if (activeCapture && Date.now() - activeCapture.at > 9000) activeCapture = null;
    }, 9500);
  }

  function recordApiRequest(request) {
    if (!activeCapture || Date.now() - activeCapture.at > 9000) return;
    if (!request || !isEamsRequest(request.url)) return;
    if (/\.(?:js|css|png|jpg|jpeg|gif|svg|ico)(?:\?|$)/i.test(request.url)) return;

    const template = {
      kind: activeCapture.kind,
      at: Date.now(),
      source: activeCapture.source,
      request: {
        type: request.type,
        method: request.method || "GET",
        url: request.url,
        headers: sanitizeHeaders(request.headers || {}),
        body: request.body || ""
      },
      status: request.status || 0,
      responseText: request.responseText || ""
    };

    const signature = apiTemplateSignature(template);
    apiTemplates = [template, ...apiTemplates.filter((item) => apiTemplateSignature(item) !== signature)].slice(0, 40);
    writeJson(API_TEMPLATES_KEY, apiTemplates);
    updateDebugState();
    console.info("[BetterEAMS] Learned EAMS API template.", template.kind, template.request.method, template.request.url);
  }

  function apiTemplateSignature(template) {
    return [
      template.kind,
      template.request?.method,
      template.request?.url,
      normalizeTemplateBody(template.request?.body || "", template.source || {})
    ].join("\n");
  }

  function normalizeTemplateBody(body, source) {
    let text = asText(body);
    for (const value of Object.values(source)) {
      if (value) text = replaceEvery(text, value, "{lesson}");
    }
    return text;
  }

  function lessonIdentity(item) {
    return {
      id: asText(item.id),
      rawId: asText(item.rawId || item.raw?.id),
      lessonId: asText(item.lessonId || item.raw?.lessonId),
      no: asText(item.no),
      code: asText(item.code),
      name: asText(item.name)
    };
  }

  function isEamsRequest(url) {
    try {
      const parsed = new URL(url, location.href);
      return parsed.origin === location.origin && /\/eams\//.test(parsed.pathname);
    } catch (_) {
      return false;
    }
  }

  function sanitizeHeaders(headers) {
    const result = {};
    for (const [name, value] of Object.entries(headersToObject(headers))) {
      if (/^(cookie|host|origin|referer|content-length)$/i.test(name)) continue;
      if (value == null || value === "") continue;
      result[name] = value;
    }
    return result;
  }

  function headersToObject(headers) {
    const result = {};
    if (!headers) return result;
    if (headers instanceof Headers) {
      headers.forEach((value, key) => { result[key] = value; });
      return result;
    }
    if (Array.isArray(headers)) {
      for (const [key, value] of headers) result[key] = value;
      return result;
    }
    return { ...headers };
  }

  function serializeRequestBody(body) {
    if (!body) return "";
    if (typeof body === "string") return body;
    if (body instanceof URLSearchParams) return body.toString();
    if (body instanceof FormData) return new URLSearchParams([...body.entries()].map(([key, value]) => [key, asText(value)])).toString();
    try {
      return JSON.stringify(body);
    } catch (_) {
      return asText(body);
    }
  }

  function serializeForm(form) {
    try {
      return new URLSearchParams(new FormData(form)).toString();
    } catch (_) {
      return "";
    }
  }

  function collectOriginalActions(item) {
    const row = rowIndex.get(item.id) || item.row;
    if (!row) return [];

    const headers = headersForRow(row);
    const elements = [...row.querySelectorAll("a, button, input[type='button'], input[type='submit'], input[type='image']")]
      .filter((element) => !element.closest(`#${APP_ID}-panel`));
    const seen = new Set();
    const actions = [];

    for (const element of elements) {
      const cell = element.closest("td, th");
      const cellIndex = cell ? [...cell.parentElement.children].indexOf(cell) : -1;
      const header = headers[cellIndex] || "";
      const action = describeOriginalAction(element, header, cellIndex);
      if (!action) continue;

      const href = element.getAttribute("href") || "";
      const signature = `${action.kind}:${action.label}:${cellIndex}:${href}:${element.getAttribute("onclick") || ""}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      actions.push(action);
    }

    return actions.sort((a, b) => a.priority - b.priority);
  }

  function describeOriginalAction(element, header, cellIndex) {
    const ownText = cleanText(
      element.textContent ||
      element.value ||
      element.title ||
      element.getAttribute("aria-label") ||
      element.getAttribute("alt") ||
      ""
    );
    const title = cleanText([
      element.title,
      element.getAttribute("aria-label"),
      element.getAttribute("alt"),
      element.getAttribute("href")
    ].filter(Boolean).join(" "));
    const combined = `${header} ${ownText} ${title}`;
    const disabled = Boolean(element.disabled || element.getAttribute("aria-disabled") === "true");
    let label = ownText || "打开";
    let kind = "other";
    let priority = 80;

    if (/课程名称/.test(header)) {
      label = /大纲|syllabus/i.test(combined) ? "课程大纲" : "课程详情/大纲";
      kind = "detail";
      priority = 30;
    } else if (/教师|老师|主讲/.test(header)) {
      label = "教师简介";
      kind = "teacher";
      priority = 40;
    } else if (/操作|选课|退课|退选|退掉|撤销|取消|删除/.test(combined)) {
      if (/退课|退选|退掉|撤销|取消|删除/.test(combined)) {
        label = ownText || "退课";
        kind = "drop";
        priority = 11;
      } else if (/选课|补选|加入|选择/.test(combined)) {
        label = ownText || "选课";
        kind = "enroll";
        priority = 10;
      } else {
        label = ownText || "执行";
        kind = "operation";
        priority = 20;
      }
    } else if (/课程详情|详情|大纲|介绍|syllabus/i.test(combined)) {
      label = /大纲|syllabus/i.test(combined) ? "课程大纲" : "课程详情/大纲";
      kind = "detail";
      priority = 30;
    } else if (/教师|老师|简介|主页/.test(combined)) {
      label = "教师简介";
      kind = "teacher";
      priority = 40;
    } else if (/查看|打开|详情/.test(combined)) {
      label = ownText || "查看";
      kind = "view";
      priority = 50;
    }

    if (kind === "other" && !/查看|打开|详情|选|退|删|撤|大纲|简介|http|javascript/i.test(combined)) {
      return null;
    }

    return {
      element,
      label: shortenLabel(label),
      kind,
      priority,
      disabled,
      title: title || ownText || header,
      cellIndex
    };
  }

  function headersForRow(row) {
    if (rowHeaderCache.has(row)) return rowHeaderCache.get(row);

    const table = row.closest("table");
    if (!table) return [];
    const rows = [...table.querySelectorAll("tr")];
    const rowIndexInTable = rows.indexOf(row);
    const before = rows.slice(0, Math.max(rowIndexInTable, 0));
    const candidates = before.filter((candidate) => {
      const text = cleanText(candidate.textContent);
      return /课程序号|课程代码|课程名称|教师|开课院系|课程安排|操作|已选\/上限/.test(text);
    });
    const headerRow = candidates[candidates.length - 1];
    const headers = headerRow ? [...headerRow.children].map((cell) => cleanText(cell.textContent)) : [];
    rowHeaderCache.set(row, headers);
    return headers;
  }

  function clearFilters() {
    Object.assign(state, {
      ...DEFAULT_STATE,
      collapsed: false,
      showStagedOnTimetable: state.showStagedOnTimetable,
      showEmptyWeekends: state.showEmptyWeekends,
      ignoredPlanGroups: state.ignoredPlanGroups,
      privacyMode: state.privacyMode,
      theme: state.theme,
      filtersOpen: state.filtersOpen
    });
    applyStateToControls();
    render();
  }

  function togglePanel() {
    state.collapsed = !state.collapsed;
    panel.classList.toggle("is-collapsed", state.collapsed);
    saveState();
  }

  function scheduleRender() {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(render, 80);
  }

  function saveState() {
    writeJson(STORAGE_KEY, state);
  }

  function hasDay(item, dayText) {
    const day = DAYS.indexOf(dayText);
    return item.arrangeInfo.some((slot) => Number(slot.weekDay) === day);
  }

  function hasPeriod(item, period) {
    return item.arrangeInfo.some((slot) => Number(slot.startUnit) <= period && Number(slot.endUnit) >= period);
  }

  function hasConflict(item) {
    if (!favorites.size || favorites.has(item.id)) return false;
    const favoriteLessons = lessons.filter((lesson) => favorites.has(lesson.id));
    return favoriteLessons.some((selected) => schedulesOverlap(item.arrangeInfo, selected.arrangeInfo));
  }

  function hasVisibleConflict(item) {
    if (!item) return false;
    if (hasConflict(item)) return true;
    if (conflictingAppliedLessons(item).length) return true;
    if (activePlanLessonIds().has(item.id) && hasSandboxConflict(item)) return true;
    return false;
  }

  function conflictingAppliedLessons(item) {
    if (!item || isAppliedLesson(item) || !Array.isArray(item.arrangeInfo) || !item.arrangeInfo.length) return [];
    return lessons.filter((lesson) =>
      lesson.id !== item.id &&
      isAppliedLesson(lesson) &&
      Array.isArray(lesson.arrangeInfo) &&
      lesson.arrangeInfo.length &&
      schedulesOverlap(item.arrangeInfo, lesson.arrangeInfo)
    );
  }

  function schedulesOverlap(aSlots, bSlots) {
    if (!Array.isArray(aSlots) || !Array.isArray(bSlots)) return false;
    for (const a of aSlots) {
      for (const b of bSlots) {
        if (Number(a.weekDay) !== Number(b.weekDay)) continue;
        const aRange = slotMinuteRange(a);
        const bRange = slotMinuteRange(b);
        if (!aRange || !bRange) continue;
        if (aRange[1] <= bRange[0] || bRange[1] <= aRange[0]) continue;
        if (!weeksOverlap(a.weekState, b.weekState)) continue;
        return true;
      }
    }
    return false;
  }

  function weeksOverlap(a = "", b = "") {
    if (!a || !b) return true;
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i += 1) {
      if (a[i] === "1" && b[i] === "1") return true;
    }
    return false;
  }

  function formatSchedule(arrangeInfo) {
    if (!Array.isArray(arrangeInfo) || !arrangeInfo.length) return "";
    return arrangeInfo.map(scheduleSlotLine).filter(Boolean).join("；");
  }

  function scheduleSlotLine(slot) {
    const day = DAYS[Number(slot.weekDay)] || `周${slot.weekDay}`;
    const startUnit = Number(slot.startUnit);
    const endUnit = Number(slot.endUnit);
    const units = Number.isFinite(startUnit) && Number.isFinite(endUnit) ?
      (startUnit === endUnit ? `${startUnit}` : `${startUnit}-${endUnit}`) :
      "";
    const weeks = asText(slot.weekStateDigest);
    const rooms = asText(slot.rooms);
    const time = formatTimeRange(slot.startTime, slot.endTime);
    return [day, units ? `${units}节` : "", weeks ? `${weeks}周` : "", time, rooms].filter(Boolean).join(" ");
  }

  function formatTimeRange(start, end) {
    const s = formatClock(start);
    const e = formatClock(end);
    if (s && e && s === e) return s;
    return s && e ? `${s}-${e}` : "";
  }

  function formatClock(value) {
    const text = asText(value);
    if (!text) return "";
    const colon = text.match(/^(\d{1,2})\s*:\s*(\d{2})$/);
    if (colon) return `${colon[1].padStart(2, "0")}:${colon[2]}`;
    const compact = text.padStart(4, "0");
    if (!/^\d{4}$/.test(compact)) return "";
    return `${compact.slice(0, 2)}:${compact.slice(2)}`;
  }

  function parseCapacity(value) {
    const text = asText(value);
    const match = text.match(/(\d+)\s*\/\s*(\d+)/);
    if (!match) return { count: "", limit: "" };
    return { count: match[1], limit: match[2] };
  }

  function normalizeScheduleText(value) {
    return cleanText(value)
      .replace(/\bMon(?:day)?\b/gi, " 周一")
      .replace(/\bTue(?:sday)?\b/gi, " 周二")
      .replace(/\bWed(?:nesday)?\b/gi, " 周三")
      .replace(/\bThu(?:r|rs|rsday|rday)?\b/gi, " 周四")
      .replace(/\bFri(?:day)?\b/gi, " 周五")
      .replace(/\bSat(?:urday)?\b/gi, " 周六")
      .replace(/\bSun(?:day)?\b/gi, " 周日")
      .replace(/\s*；\s*/g, "；")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isPlaceholderLessonName(target, key) {
    if (key !== "name") return false;
    const name = normalizeSearchText(target.name);
    if (!name) return false;
    return [target.no, target.code, target.id, target.rawId, target.lessonId]
      .map(normalizeSearchText)
      .filter(Boolean)
      .some((value) => value === name);
  }

  function shortenLabel(value) {
    const text = asText(value).replace(/\s+/g, " ");
    if (text.length <= 8) return text;
    if (/课程详情|课程大纲/.test(text)) return text;
    if (/教师简介/.test(text)) return text;
    return `${text.slice(0, 7)}…`;
  }

  function markOriginalRows(filtered) {
    const visible = new Set(filtered.map((item) => item.id));
    for (const [id, row] of rowIndex) {
      row.classList.toggle("better-eams-match", visible.has(id));
      if (state.query || state.type || state.dept || state.credit || state.day || state.period || state.gradeRecord || state.status !== "all" || state.availability !== "all" || state.coursebench !== "all" || state.onlyFavorites || state.hideConflict || state.onlyPlanGaps) {
        row.classList.toggle("better-eams-dim", !visible.has(id));
      } else {
        row.classList.remove("better-eams-dim");
      }
    }
  }

  function improveLegacyPage() {
    document.documentElement.classList.add("better-eams-active");
    for (const cell of document.querySelectorAll("td, th")) {
      const text = cleanText(cell.textContent);
      if (text && !cell.title) cell.title = text;
    }
  }

  function hideLegacyPageChrome() {
    document.documentElement.classList.add("better-eams-full-app");
    const keep = new Set([
      `${APP_ID}-panel`,
      `${APP_ID}-portal`,
      `${APP_ID}-recovery`,
      `${APP_ID}-confirm`
    ]);
    for (const node of [...document.body.children]) {
      if (keep.has(node.id) || node.classList.contains("beams-toast") || node.classList.contains("beams-confirm-overlay") || node.classList.contains("beams-dialog")) {
        node.classList.remove("better-eams-page-hidden");
      } else {
        node.classList.add("better-eams-page-hidden");
      }
    }
  }

  function replacementHost() {
    return legacyCourseTabsPanel() ||
      document.querySelector("#electableLessonList") ||
      document.querySelector("#electedLessonList") ||
      document.querySelector(".electTabContent") ||
      document.querySelector("table") ||
      document.body.firstElementChild ||
      document.body;
  }

  function hideLegacyCourseLists() {
    const selectors = [
      "#courseTable",
      "#requiredCourse",
      "#electGroupResultsTable",
      "#electDescription",
      "#electableLessonList",
      "#electedLessonList"
    ];
    for (const node of document.querySelectorAll(selectors.join(","))) {
      if (node.closest(`#${APP_ID}-panel`)) continue;
      node.classList.add("better-eams-legacy-hidden");
    }

    const tabsPanel = legacyCourseTabsPanel();
    if (tabsPanel && !tabsPanel.closest(`#${APP_ID}-panel`)) {
      tabsPanel.classList.add("better-eams-legacy-hidden");
    }

    hideLegacyPaginationBars();
  }

  function legacyCourseTabsPanel() {
    return document.querySelector("#electableLessonList")?.closest(".electTabPanel") ||
      document.querySelector("#electedLessonList")?.closest(".electTabPanel") ||
      null;
  }

  function hideLegacyPaginationBars() {
    for (const node of document.querySelectorAll(".girdbar-pgbar, .gridbar")) {
      if (node.closest(`#${APP_ID}-panel`)) continue;
      const bar = node.classList.contains("gridbar") ? node : node.closest(".gridbar") || node;
      if (bar.closest(`#${APP_ID}-panel`)) continue;
      if (!isCourseGridPaginationBar(bar)) continue;
      bar.classList.add("better-eams-legacy-hidden");
    }
  }

  function isCourseGridPaginationBar(bar) {
    if (!bar || bar.closest("#courseTable, #requiredCourse, #electGroupResultsTable")) return false;
    if (!bar.querySelector(".pgButton, .pgButtonHover")) return false;
    const grid = bar.closest(".grid");
    const text = cleanText(grid?.textContent || bar.textContent);
    return /课程列表|课程名称|课程序号|课程代码|已选\/上限|选课|退课/.test(text);
  }

  function observePageChanges() {
    const observer = new MutationObserver(() => {
      const signature = pageSignature();
      if (signature !== lastSignature) {
        window.clearTimeout(renderTimer);
        renderTimer = window.setTimeout(refreshLessons, 250);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function pageSignature() {
    const rowCount = document.querySelectorAll("tr").length;
    const scriptLength = [...document.scripts].reduce((sum, script) => sum + (script.textContent || "").length, 0);
    const lessonCount = Array.isArray(getPageWindow().lessonJSONs) ? getPageWindow().lessonJSONs.length : 0;
    return `${rowCount}:${scriptLength}:${lessonCount}:${originalRowsSignature()}`;
  }

  function originalRowsSignature() {
    const rowText = [...document.querySelectorAll("tr")]
      .filter((row) => row.children.length >= 3 && !row.closest(`#${APP_ID}-panel`))
      .map((row) => normalizeSearchText(row.textContent || "").slice(0, 180))
      .join("|");
    return hashText(rowText);
  }

  function hashText(value) {
    let hash = 0;
    const text = asText(value);
    for (let i = 0; i < text.length; i += 1) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return String(hash);
  }

  function exposeDebugApi() {
    const pageWindow = getPageWindow();
    try {
      pageWindow.__BetterEAMS = {
        version: APP_VERSION,
        getState: debugState,
        refresh: refreshLessons,
        locate: debugLocateLesson,
        lessons: debugLessons
      };
      updateDebugState();
    } catch (_) {}
  }

  function updateDebugState() {
    const pageWindow = getPageWindow();
    try {
      if (pageWindow.__BetterEAMS) pageWindow.__BetterEAMS.state = debugState();
    } catch (_) {}
    updateDebugDataset();
  }

  function debugState() {
    const courseTable = document.querySelector("#courseTable");
    const electDescription = document.querySelector("#electDescription");
    const electable = document.querySelector("#electableLessonList");
    const elected = document.querySelector("#electedLessonList");
    return {
      version: APP_VERSION,
      lessonCount: lessons.length,
      studentCategoryMapCount: studentCourseCategories.byCourseId.size,
      studentCategoryFallback: studentCourseCategories.fallback,
      studentCategorySource: studentCourseCategories.source,
      rowIndexCount: rowIndex.size,
      apiTemplateCount: apiTemplates.length,
      planGapCount: curriculumPlan.gaps.length,
      planMatchedLessonCount: lessons.filter(hasCurriculumPlanGap).length,
      planActionableGapCount: curriculumPlan.gaps.filter((gap) => gap.kind !== "group" || gap.actionable).length,
      planGapLabels: curriculumPlan.gaps.slice(0, 12).map(planGapLabel),
      planActionableGapLabels: curriculumPlan.gaps
        .filter((gap) => gap.kind !== "group" || gap.actionable)
        .slice(0, 12)
        .map(planGapLabel),
      planLoading: curriculumPlanLoading,
      planLoaded: curriculumPlanLoaded,
      planError: curriculumPlanError,
      courseBenchLoaded,
      courseBenchCatalogCount: courseBenchCatalog.size,
      courseBenchMatchedLessonCount: lessons.filter((item) => Boolean(item.courseBenchRating)).length,
      courseBenchRatedLessonCount: lessons.filter((item) => Boolean(item.courseBenchRating?.commentCount > 0)).length,
      courseBenchError,
      summary: panel?.querySelector('[data-role="summary"]')?.textContent.trim() || "",
      courseTableVisible: isVisible(courseTable),
      courseTableHiddenClass: Boolean(courseTable?.classList.contains("better-eams-legacy-hidden")),
      electDescriptionVisible: isVisible(electDescription),
      electDescriptionHiddenClass: Boolean(electDescription?.classList.contains("better-eams-legacy-hidden")),
      electableHidden: electable ? !isVisible(electable) : null,
      electedHidden: elected ? !isVisible(elected) : null,
      visibleLegacyPageButtons: visibleLegacyPageButtons().length,
      visibleLocateButtons: document.querySelectorAll(`#${APP_ID}-panel [data-action="locate"]`).length,
      hasCrossPageFailureText: document.body?.textContent?.includes("跨页查找失败") || false,
      activeFilters: activeFilterLabels()
    };
  }

  function updateDebugDataset() {
    if (!panel) return;
    const state = debugState();
    panel.dataset.lessonCount = String(state.lessonCount);
    panel.dataset.studentCategoryMapCount = String(state.studentCategoryMapCount);
    panel.dataset.studentCategoryFallback = state.studentCategoryFallback;
    panel.dataset.rowIndexCount = String(state.rowIndexCount);
    panel.dataset.apiTemplateCount = String(state.apiTemplateCount);
    panel.dataset.planGapCount = String(state.planGapCount);
    panel.dataset.planMatchedLessonCount = String(state.planMatchedLessonCount);
    panel.dataset.planActionableGapCount = String(state.planActionableGapCount);
    panel.dataset.planLoading = String(state.planLoading);
    panel.dataset.planLoaded = String(state.planLoaded);
    panel.dataset.courseBenchLoaded = String(state.courseBenchLoaded);
    panel.dataset.courseBenchCatalogCount = String(state.courseBenchCatalogCount);
    panel.dataset.courseBenchMatchedLessonCount = String(state.courseBenchMatchedLessonCount);
    panel.dataset.courseBenchRatedLessonCount = String(state.courseBenchRatedLessonCount);
    panel.dataset.courseTableVisible = String(state.courseTableVisible);
    panel.dataset.electDescriptionVisible = String(state.electDescriptionVisible);
    panel.dataset.electableHidden = String(state.electableHidden);
    panel.dataset.electedHidden = String(state.electedHidden);
    panel.dataset.visibleLegacyPageButtons = String(state.visibleLegacyPageButtons);
    panel.dataset.visibleLocateButtons = String(state.visibleLocateButtons);
    panel.dataset.hasCrossPageFailureText = String(state.hasCrossPageFailureText);
    panel.dataset.panelWidth = String(Math.round(panel.getBoundingClientRect().width));
    panel.dataset.viewportWidth = String(window.innerWidth);
  }

  function visibleLegacyPageButtons() {
    return [...document.querySelectorAll(".pgButton, .pgButtonHover")]
      .filter((node) => !node.closest(`#${APP_ID}-panel`) && isVisible(node));
  }

  function debugLocateLesson(query) {
    const item = findLessonForDebug(query);
    if (!item) {
      toast(`没有找到课程：${asText(query) || "空查询"}`);
      return false;
    }
    locateOriginalRow(item.id);
    return true;
  }

  function debugLessons() {
    return lessons.map((item) => ({
      id: item.id,
      no: item.no,
      code: item.code,
      courseId: asText(item.raw?.courseId),
      name: item.name,
      category: item.category,
      categorySource: item.categorySource,
      sourceCourseTypeName: item.sourceCourseTypeName,
      elected: item.elected,
      preElect: item.preElect,
      electable: item.electable,
      capacity: capacityText(item),
      planMatches: curriculumPlanMatches(item).map((match) => match.label)
    }));
  }

  function findLessonForDebug(query) {
    const normalized = normalizeSearchText(query);
    if (!normalized) return null;
    const tokens = buildQueryTokens(query);
    return lessons.find((item) => normalizeSearchText(item.id) === normalized || normalizeSearchText(item.no) === normalized) ||
      lessons.find((item) => normalizeSearchText(item.code) === normalized) ||
      lessons.find((item) => tokens.every((token) => lessonMatchesQueryToken(item, token))) ||
      null;
  }

  function isVisible(element) {
    if (!element) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
  }

  function toast(message) {
    const node = document.createElement("div");
    node.className = "beams-toast";
    node.textContent = message;
    document.body.appendChild(node);
    setTimeout(() => node.classList.add("is-visible"));
    setTimeout(() => {
      node.classList.remove("is-visible");
      setTimeout(() => node.remove(), 180);
    }, 1800);
  }

  function injectStyles() {
    const style = document.createElement("style");
    style.textContent = `
      #better-eams-panel {
        --beams-bg: #ffffff;
        --beams-canvas: #f6f6f3;
        --beams-panel: #fafaf8;
        --beams-text: #18181b;
        --beams-subtext: #4a4943;
        --beams-muted: #69675f;
        --beams-border: #e4e3dc;
        --beams-border-subtle: #f0efe9;
        --beams-border-strong: #cbc9bf;
        --beams-accent: #18181b;
        --beams-accent-fg: #ffffff;
        --beams-accent-hover: #2f2f35;
        --beams-accent-soft: #f0efe9;
        --beams-sage: #15803d;
        --beams-sage-bg: #eff7f2;
        --beams-sage-border: #bbf7d0;
        --beams-cobalt: #1d4ed8;
        --beams-cobalt-bg: #eff4ff;
        --beams-cobalt-border: #93c5fd;
        --beams-danger: #b91c1c;
        --beams-danger-bg: #fef2f2;
        --beams-danger-border: #e7b9b9;
        --beams-warning: #a16207;
        --beams-warning-bg: #fefce8;
        --beams-warning-border: #fde68a;
        --beams-open: #15803d;
        --beams-fav-bg: #fcfcfa;
        --beams-preview-bg: #fffef7;
        --beams-disabled-bg: #f3f2ed;
        --beams-backtop-bg: rgba(255, 255, 255, 0.94);
        position: relative;
        left: 50%;
        z-index: 30;
        width: calc(100vw - 8px);
        max-width: none;
        height: min(940px, calc(100vh - 20px));
        margin: 8px 0 12px calc(-50vw + 4px);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        color: var(--beams-text);
        background: var(--beams-bg);
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        box-shadow: 0 8px 24px rgba(24, 24, 27, 0.08);
        font: 12.5px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      }
      html[data-beams-theme="dark"] #better-eams-panel,
      html[data-beams-theme="dark"] dialog.beams-dialog,
      html[data-beams-theme="dark"] #better-eams-portal,
      html[data-beams-theme="dark"] #better-eams-recovery {
        --beams-bg: #111113;
        --beams-canvas: #0a0a0c;
        --beams-panel: #18181b;
        --beams-text: #f4f4f5;
        --beams-subtext: #d4d4d8;
        --beams-muted: #9ca3af;
        --beams-border: #27272a;
        --beams-border-subtle: #1f1f23;
        --beams-border-strong: #3f3f46;
        --beams-accent: #f4f4f5;
        --beams-accent-fg: #111113;
        --beams-accent-hover: #e4e4e7;
        --beams-accent-soft: #222226;
        --beams-sage: #4ade80;
        --beams-sage-bg: rgba(22, 163, 74, 0.16);
        --beams-sage-border: rgba(74, 222, 128, 0.35);
        --beams-cobalt: #60a5fa;
        --beams-cobalt-bg: rgba(37, 99, 235, 0.18);
        --beams-cobalt-border: rgba(96, 165, 250, 0.38);
        --beams-danger: #f87171;
        --beams-danger-bg: rgba(220, 38, 38, 0.16);
        --beams-danger-border: rgba(248, 113, 113, 0.38);
        --beams-warning: #fbbf24;
        --beams-warning-bg: rgba(217, 119, 6, 0.16);
        --beams-warning-border: rgba(251, 191, 36, 0.35);
        --beams-open: #4ade80;
        --beams-fav-bg: #16161a;
        --beams-preview-bg: #1b1811;
        --beams-disabled-bg: #18181b;
        --beams-backtop-bg: rgba(24, 24, 27, 0.94);
        color-scheme: dark;
      }
      html[data-beams-theme="dark"].better-eams-full-app,
      html[data-beams-theme="dark"].better-eams-full-app body {
        background: #0a0a0c !important;
      }
      html.better-eams-full-app,
      html.better-eams-full-app body {
        min-height: 100%;
        margin: 0 !important;
        background: #f6f6f3 !important;
      }
      html.better-eams-full-app body {
        overflow: hidden;
      }
      html.better-eams-full-app #better-eams-panel {
        left: 0;
        width: 100vw;
        height: 100vh;
        margin: 0;
        border: 0;
        border-radius: 0;
        box-shadow: none;
      }
      #better-eams-panel * { box-sizing: border-box; }
      #better-eams-panel [hidden] { display: none !important; }
      #better-eams-panel .beams-mono {
        font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
        font-variant-numeric: tabular-nums;
      }
      #better-eams-panel button,
      #better-eams-panel input,
      #better-eams-panel select {
        font: inherit;
      }
      #better-eams-panel :is(button, a, input, select, summary, [tabindex="0"]):focus-visible {
        outline: 2px solid var(--beams-accent);
        outline-offset: 2px;
      }
      #better-eams-panel button {
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
        cursor: pointer;
        transition: border-color .12s ease, background-color .12s ease, color .12s ease;
      }
      #better-eams-panel button:hover:not(:disabled) {
        border-color: var(--beams-border-strong);
        background: var(--beams-panel);
      }
      .beams-head {
        flex: 0 0 auto;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
        min-height: 46px;
        padding: 7px 14px;
        border-bottom: 1px solid var(--beams-border);
        background: var(--beams-bg);
      }
      .beams-brand {
        display: flex;
        align-items: baseline;
        gap: 8px;
      }
      .beams-title {
        display: flex;
        align-items: baseline;
        gap: 7px;
      }
      .beams-title h1 {
        margin: 0;
        font-size: 14.5px;
        font-weight: 700;
        letter-spacing: -0.02em;
        color: var(--beams-text);
      }
      .beams-head-sep {
        color: var(--beams-border-strong);
      }
      .beams-head-sub {
        color: var(--beams-muted);
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      .beams-version-tag {
        font-family: ui-monospace, "SF Mono", SFMono-Regular, Menlo, monospace;
        font-size: 10.5px;
        color: var(--beams-muted);
      }
      .beams-page-meta {
        margin-left: auto;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 14px;
        color: var(--beams-subtext);
        font-size: 12px;
      }
      .beams-meta-student {
        min-height: 28px;
        padding: 0 8px !important;
        border: 1px solid transparent !important;
        background: transparent !important;
        color: var(--beams-muted) !important;
        font-size: 12px;
        white-space: nowrap;
      }
      .beams-meta-student:hover {
        border-color: var(--beams-border) !important;
        background: var(--beams-panel) !important;
        color: var(--beams-subtext) !important;
      }
      .beams-meta-student.is-masked {
        border-color: var(--beams-border) !important;
        background: var(--beams-panel) !important;
      }
      .beams-meta-credit {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        white-space: nowrap;
      }
      .beams-credit-text b {
        font-weight: 600;
        color: var(--beams-text);
        margin-right: 3px;
      }
      .beams-credit-bar {
        display: inline-block;
        width: 52px;
        height: 5px;
        border-radius: 99px;
        background: var(--beams-border);
        overflow: hidden;
      }
      .beams-credit-bar i {
        display: block;
        height: 100%;
        border-radius: inherit;
        background: var(--beams-accent);
      }
      .beams-credit-bar i.is-over {
        background: var(--beams-danger);
      }
      .beams-meta-link {
        display: inline-flex;
        align-items: center;
        min-height: 28px;
        padding: 0 9px;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        color: var(--beams-text);
        background: var(--beams-bg);
        font-size: 12px;
        font-weight: 500;
        text-decoration: none;
        white-space: nowrap;
      }
      .beams-meta-link:hover {
        border-color: var(--beams-border-strong);
        background: var(--beams-panel);
      }
      .beams-mini {
        min-height: 28px;
        padding: 0 10px;
        font-size: 12px;
      }
      .beams-body {
        min-height: 0;
        flex: 1;
        display: grid;
        grid-template-columns: minmax(470px, 45.5vw) minmax(470px, 1fr);
        gap: 0;
        padding: 0;
        background: var(--beams-canvas);
        overflow: hidden;
      }
      .beams-left-pane,
      .beams-right-pane {
        position: relative;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .beams-left-pane {
        background: var(--beams-bg);
        border-right: 1px solid var(--beams-border);
      }
      .beams-right-pane {
        background: var(--beams-canvas);
      }
      .beams-right-toolbar {
        flex: 0 0 auto;
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding: 9px 14px;
        border-bottom: 1px solid var(--beams-border);
        background: var(--beams-bg);
      }
      .beams-search-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .beams-search-box {
        flex: 1 1 210px;
        min-width: 0;
      }
      .beams-search-box input {
        width: 100%;
        height: 32px;
        border: 1px solid var(--beams-border-strong);
        border-radius: 6px;
        padding: 0 10px;
        background: var(--beams-bg);
        color: var(--beams-text);
      }
      .beams-search-box input:focus {
        border-color: var(--beams-accent);
        outline: none;
      }
      .beams-sort-inline {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 32px;
        padding: 0 8px;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        background: var(--beams-panel);
        color: var(--beams-muted);
        font-size: 12px;
      }
      .beams-sort-inline select {
        height: 26px;
        border: 0;
        background: transparent;
        color: var(--beams-text);
        font-weight: 500;
        cursor: pointer;
        outline: none;
      }
      .beams-filter-toggle-btn {
        min-height: 32px;
        padding: 0 10px;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-weight: 500;
      }
      .beams-filter-toggle-btn.is-active {
        border-color: var(--beams-accent);
        background: var(--beams-accent-soft);
      }
      .beams-filter-count {
        min-width: 17px;
        height: 17px;
        padding: 0 4px;
        border-radius: 4px;
        background: var(--beams-accent);
        color: var(--beams-accent-fg);
        font-size: 10.5px;
        font-variant-numeric: tabular-nums;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .beams-clear-btn {
        min-height: 32px;
        padding: 0 9px;
        color: var(--beams-muted);
      }
      .beams-toggles {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .beams-toggle-pill {
        min-height: 26px;
        padding: 0 9px;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        background: var(--beams-bg);
        color: var(--beams-subtext);
        font-size: 12px;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
        user-select: none;
        white-space: nowrap;
        transition: border-color .12s ease, background-color .12s ease, color .12s ease;
      }
      .beams-toggle-pill input {
        margin: 0;
        accent-color: var(--beams-accent);
        cursor: pointer;
      }
      .beams-toggle-pill:hover {
        border-color: var(--beams-border-strong);
      }
      .beams-toggle-pill.is-checked {
        border-color: var(--beams-accent);
        background: var(--beams-accent);
        color: var(--beams-accent-fg);
      }
      .beams-toggle-pill.is-checked input {
        accent-color: var(--beams-accent-fg);
      }
      .beams-active-filters {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px;
      }
      .beams-filter-chip {
        min-height: 24px;
        padding: 0 7px;
        border-color: var(--beams-border-strong) !important;
        border-radius: 4px !important;
        background: var(--beams-accent-soft) !important;
        color: var(--beams-text) !important;
        font-size: 11.5px;
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .beams-chip-x {
        color: var(--beams-muted);
        font-size: 13px;
        line-height: 1;
      }
      .beams-controls-drawer {
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        padding: 9px 10px;
        background: var(--beams-panel);
      }
      .beams-controls {
        display: grid;
        grid-template-columns: repeat(3, minmax(115px, 1fr));
        gap: 8px;
      }
      .beams-field {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .beams-field span {
        color: var(--beams-muted);
        font-size: 11px;
      }
      .beams-field select {
        min-width: 0;
        height: 28px;
        border: 1px solid var(--beams-border-strong);
        border-radius: 6px;
        padding: 0 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
      }
      .beams-field select:focus {
        border-color: var(--beams-accent);
        outline: none;
      }
      .beams-ignored-plan-bar {
        margin-top: 8px;
        padding-top: 7px;
        border-top: 1px solid var(--beams-border);
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        color: var(--beams-muted);
      }
      .beams-ignored-chip,
      .beams-ignored-reset {
        min-height: 24px;
        padding: 0 7px;
        font-size: 11px;
        background: var(--beams-bg) !important;
      }
      .beams-sandbox-summary {
        position: relative;
        flex: 0 0 auto;
        border-top: 1px solid var(--beams-border);
        padding: 7px 12px;
        background: var(--beams-panel);
        color: var(--beams-subtext);
      }
      .beams-sandbox-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 10px;
      }
      .beams-sandbox-left {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        min-width: 0;
      }
      .beams-plan-switcher {
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .beams-plan-select {
        max-width: 132px;
        height: 28px;
        border: 1px solid var(--beams-border-strong);
        border-radius: 6px;
        padding: 0 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
        font-size: 12px;
        font-weight: 500;
      }
      .beams-plan-icon-btn {
        min-width: 26px;
        min-height: 28px;
        padding: 0 6px;
        font-size: 11px;
      }
      .beams-plan-icon-btn.is-danger-subtle {
        color: var(--beams-danger) !important;
        border-color: var(--beams-danger-border) !important;
      }
      .beams-sandbox-metrics {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px 8px;
        font-size: 12px;
      }
      .beams-sandbox-stat {
        color: var(--beams-text);
        white-space: nowrap;
      }
      .beams-sandbox-stat.is-staged {
        color: var(--beams-cobalt);
        font-weight: 500;
      }
      .beams-sandbox-stat.is-muted {
        color: var(--beams-muted);
      }
      .beams-muted-num {
        color: var(--beams-muted);
      }
      .beams-sandbox-ok {
        color: var(--beams-sage);
        font-size: 11.5px;
      }
      .beams-sandbox-conflict-count {
        color: var(--beams-danger);
        font-weight: 500;
        font-size: 11.5px;
      }
      .beams-sandbox-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px;
      }
      .beams-sandbox-actions button {
        min-height: 28px;
        padding: 0 8px;
        font-size: 12px;
      }
      .beams-roster-toggle.is-open {
        border-color: var(--beams-accent);
        background: var(--beams-accent-soft);
        font-weight: 500;
      }
      .beams-staged-vis-btn.is-staged-visibility-active {
        border-color: var(--beams-cobalt-border);
        background: var(--beams-cobalt-bg);
        color: var(--beams-cobalt);
      }
      .beams-sandbox-actions .beams-apply-plan:not(:disabled) {
        border-color: var(--beams-accent);
        background: var(--beams-accent);
        color: var(--beams-accent-fg);
        font-weight: 500;
      }
      .beams-sandbox-actions .beams-apply-plan:not(:disabled):hover {
        background: var(--beams-accent-hover);
      }
      .beams-sandbox-actions button:disabled {
        opacity: 0.45;
        cursor: not-allowed;
        background: var(--beams-disabled-bg);
        color: var(--beams-muted);
      }
      .beams-plan-roster-drawer {
        position: absolute;
        left: 10px;
        right: 10px;
        bottom: calc(100% + 6px);
        z-index: 25;
        max-height: min(360px, 50vh);
        overflow-y: auto;
        border: 1px solid var(--beams-border-strong);
        border-radius: 6px;
        padding: 10px 12px;
        background: var(--beams-bg);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.24);
      }
      .beams-roster-drawer-head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-bottom: 7px;
        margin-bottom: 6px;
        border-bottom: 1px solid var(--beams-border);
      }
      .beams-roster-drawer-head strong {
        font-size: 13px;
        color: var(--beams-text);
      }
      .beams-roster-drawer-head span {
        font-size: 11.5px;
        color: var(--beams-muted);
      }
      .beams-roster-close {
        margin-left: auto;
        min-width: 28px;
        min-height: 28px;
        padding: 0;
        font-size: 16px;
        line-height: 1;
      }
      .beams-sandbox-conflicts {
        margin-bottom: 8px;
        padding: 7px 9px;
        border: 1px solid var(--beams-danger-border);
        border-radius: 6px;
        background: var(--beams-danger-bg);
        color: var(--beams-danger);
        font-size: 12px;
      }
      .beams-sandbox-conflicts ul {
        margin: 4px 0 0;
        padding-left: 16px;
      }
      .beams-plan-roster-list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .beams-plan-roster-list li {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 32px;
        padding: 4px 0;
        border-bottom: 1px solid var(--beams-border-subtle);
      }
      .beams-plan-roster-list li:last-child {
        border-bottom: 0;
      }
      .beams-roster-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex: 0 0 auto;
        background: var(--beams-muted);
      }
      .beams-roster-dot.is-applied {
        background: #16a34a;
      }
      .beams-roster-dot.is-staged {
        background: #2563eb;
      }
      .beams-roster-jump {
        flex: 1;
        min-width: 0;
        min-height: 28px;
        padding: 2px 6px !important;
        border: 0 !important;
        background: transparent !important;
        text-align: left;
        display: flex;
        align-items: baseline;
        gap: 7px;
      }
      .beams-roster-jump:hover {
        background: var(--beams-panel) !important;
      }
      .beams-roster-jump span {
        color: var(--beams-muted);
        font-size: 11px;
        flex: 0 0 auto;
      }
      .beams-roster-jump strong {
        min-width: 0;
        font-weight: 500;
        color: var(--beams-text);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .beams-plan-roster-list em {
        flex: 0 0 auto;
        font-style: normal;
        font-size: 11px;
        color: var(--beams-muted);
        font-variant-numeric: tabular-nums;
      }
      .beams-roster-action {
        flex: 0 0 auto;
        min-height: 26px;
        min-width: 44px;
        padding: 0 8px;
        font-size: 11.5px;
      }
      .beams-roster-action.is-drop {
        color: var(--beams-danger);
        border-color: #e7b9b9;
      }
      .beams-timetable {
        min-height: 0;
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        padding: 9px 12px 0;
        overflow: hidden;
        background: var(--beams-bg);
      }
      .beams-timetable-head {
        flex: 0 0 auto;
        display: flex;
        flex-direction: column;
        gap: 3px;
        margin-bottom: 6px;
      }
      .beams-timetable-head-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .beams-timetable-head strong {
        font-size: 13px;
        font-weight: 600;
      }
      .beams-timetable-sub {
        color: var(--beams-muted);
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
      }
      .beams-timetable-legend {
        margin-left: auto;
        display: inline-flex;
        align-items: center;
        gap: 9px;
      }
      .beams-weekend-toggle {
        min-height: 24px;
        padding: 0 7px;
        font-size: 11px;
        color: var(--beams-muted) !important;
      }
      .beams-weekend-toggle.is-active {
        border-color: var(--beams-border-strong) !important;
        background: var(--beams-accent-soft) !important;
        color: var(--beams-text) !important;
      }
      .beams-weekend-toggle:disabled {
        opacity: 0.65;
        cursor: default;
      }
      .beams-preview-row {
        min-height: 20px;
        display: flex;
        align-items: center;
        overflow: hidden;
      }
      .beams-calendar-legend {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: var(--beams-muted);
        font-size: 11px;
      }
      .beams-calendar-legend b {
        width: 8px;
        height: 8px;
        border-radius: 2px;
      }
      .beams-calendar-legend b.is-applied {
        background: #16a34a;
      }
      .beams-calendar-legend b.is-staged-overlay {
        background: #2563eb;
      }
      .beams-calendar-legend b.is-preview {
        background: var(--beams-warning-bg);
        border: 1px dashed var(--beams-warning);
      }
      .beams-preview-label {
        display: inline-flex;
        align-items: center;
        max-width: 100%;
        font-size: 11.5px;
        line-height: 1.3;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .beams-preview-label.is-idle {
        color: var(--beams-muted);
      }
      .beams-preview-label.is-previewing {
        padding: 1px 7px;
        border-radius: 4px;
        background: var(--beams-warning-bg);
        color: var(--beams-warning);
        font-weight: 500;
      }
      .beams-preview-label.is-slot-filter {
        padding: 1px 7px;
        border-radius: 4px;
        background: var(--beams-accent-soft);
        color: var(--beams-text);
        font-weight: 500;
      }
      .beams-calendar-wrap {
        position: relative;
        min-height: 0;
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
      }
      .beams-calendar-scroll {
        min-height: 0;
        flex: 1 1 auto;
        border-top: 1px solid var(--beams-border);
        overflow-x: hidden;
        overflow-y: auto;
        background: var(--beams-bg);
      }
      .beams-calendar-head-row {
        position: sticky;
        top: 0;
        z-index: 5;
        display: grid;
        grid-template-columns: 46px repeat(var(--beams-day-cols, 5), minmax(0, 1fr));
        min-width: 0;
        border-bottom: 1px solid var(--beams-border);
        background: var(--beams-panel);
      }
      .beams-calendar-axis-head,
      .beams-day-head {
        min-height: 25px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-right: 1px solid var(--beams-border-subtle);
        color: var(--beams-muted);
        font-size: 11px;
        font-weight: 500;
      }
      .beams-calendar-axis-head {
        border-right-color: var(--beams-border);
      }
      .beams-day-head:last-child {
        border-right: 0;
      }
      .beams-calendar-body {
        display: grid;
        grid-template-columns: 46px repeat(var(--beams-day-cols, 5), minmax(0, 1fr));
        min-width: 0;
        height: var(--beams-calendar-height, 429px);
        position: relative;
      }
      .beams-calendar-axis,
      .beams-calendar-day-column {
        position: relative;
        height: var(--beams-calendar-height, 429px);
        border-right: 1px solid var(--beams-border-subtle);
      }
      .beams-calendar-axis {
        background: var(--beams-panel);
        border-right-color: var(--beams-border);
      }
      .beams-calendar-day-column:last-child {
        border-right: 0;
      }
      .beams-calendar-axis span {
        position: absolute;
        left: 2px;
        right: 4px;
        transform: translateY(-50%);
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        line-height: 1.05;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .beams-calendar-axis span b {
        color: var(--beams-subtext);
        font-size: 10px;
        font-weight: 600;
      }
      .beams-calendar-axis span i {
        color: var(--beams-muted);
        font-size: 9px;
        font-style: normal;
      }
      .beams-calendar-hour-line {
        position: absolute;
        left: 0;
        right: 0;
        height: 1px;
        background: var(--beams-border-subtle);
        pointer-events: none;
      }
      .beams-calendar-cell-layer {
        position: absolute;
        inset: 0;
        z-index: 1;
      }
      .beams-calendar-hit-cell {
        position: absolute;
        left: 0;
        right: 0;
        margin: 0;
        border: 0 !important;
        border-radius: 0 !important;
        padding: 0;
        background: transparent !important;
        color: transparent !important;
        cursor: pointer;
        box-shadow: none;
      }
      .beams-calendar-hit-cell:hover {
        background: var(--beams-accent-soft) !important;
        opacity: 0.6;
      }
      .beams-calendar-hit-cell.is-selected {
        background: var(--beams-accent-soft) !important;
        box-shadow: inset 0 0 0 1px var(--beams-border-strong);
      }
      .beams-time-course {
        position: absolute;
        z-index: 3;
        border-left: 2.5px solid #2563eb;
        border-radius: 4px;
        padding: 3px 5px;
        background: var(--beams-cobalt-bg);
        color: var(--beams-cobalt);
        overflow: hidden;
        pointer-events: auto;
        cursor: pointer;
        transition: background-color .12s ease, box-shadow .12s ease, opacity .12s ease;
      }
      html[data-beams-theme="light"] .beams-time-course {
        color: #1e3a8a;
      }
      .beams-time-course-body {
        height: 100%;
        display: flex;
        flex-direction: column;
        gap: 1px;
        overflow: hidden;
      }
      .beams-time-course.is-applied {
        border-left-color: #16a34a;
        background: var(--beams-sage-bg);
        color: var(--beams-sage);
      }
      html[data-beams-theme="light"] .beams-time-course.is-applied {
        color: #14532d;
      }
      .beams-time-course.is-staged {
        border-left-color: #2563eb;
      }
      .beams-time-course.is-staged-overlay {
        z-index: 4;
        border: 1px dashed var(--beams-cobalt-border);
        border-left: 2.5px solid #2563eb;
        background: var(--beams-cobalt-bg);
        color: var(--beams-cobalt);
      }
      .beams-time-course.is-preview {
        z-index: 7;
        border: 1px dashed var(--beams-warning-border);
        border-left: 2.5px solid var(--beams-warning);
        background: var(--beams-warning-bg);
        color: var(--beams-warning);
        pointer-events: none;
      }
      .beams-time-course.is-week-split {
        box-shadow: inset 0 0 0 1px var(--beams-border);
      }
      .beams-time-course.is-real-conflict {
        box-shadow: inset 0 0 0 1px var(--beams-danger-border);
      }
      .beams-time-course.is-pinned-block {
        outline: 2px solid var(--beams-accent);
        outline-offset: -1px;
        z-index: 10;
      }
      .beams-time-group {
        position: absolute;
        left: 0;
        right: 0;
        z-index: 3;
        pointer-events: none;
      }
      .beams-time-group.is-open {
        z-index: 6;
      }
      .beams-time-group:hover {
        z-index: 7;
      }
      .beams-time-group:hover .beams-time-course.is-group-member:not(.is-hovered-direct) {
        opacity: 0.52;
      }
      .beams-time-course:hover,
      .beams-time-course.is-hovered-direct {
        z-index: 9;
        box-shadow: 0 3px 10px rgba(24, 24, 27, 0.14);
      }
      .beams-time-course.is-compact {
        padding: 3px 4px;
      }
      .beams-time-course.is-compact .beams-calendar-course-top strong {
        font-size: 10.5px;
        line-height: 1.2;
      }
      .beams-time-course.is-compact-wrap .beams-calendar-course-top strong {
        white-space: normal;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
        line-height: 1.22;
      }
      .beams-calendar-compact-sub {
        font-size: 9.5px !important;
        letter-spacing: -0.02em;
        opacity: 0.9;
      }
      .beams-timetable-popover {
        position: absolute;
        z-index: 30;
        border: 1px solid var(--beams-border-strong);
        border-radius: 6px;
        padding: 9px 11px;
        background: var(--beams-bg);
        color: var(--beams-text);
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22);
        pointer-events: none;
      }
      .beams-timetable-popover.is-interactive {
        pointer-events: auto;
      }
      .beams-time-course-pop-inner {
        display: grid;
        gap: 3px;
      }
      .beams-time-course-pop-top {
        display: flex;
        align-items: flex-start;
        gap: 6px;
      }
      .beams-time-course-pop-top strong {
        flex: 1;
        min-width: 0;
        font-size: 12.5px;
        line-height: 1.3;
        overflow-wrap: anywhere;
      }
      .beams-time-course-pop-top em {
        flex: 0 0 auto;
        border-radius: 4px;
        padding: 1px 5px;
        font-size: 10px;
        font-style: normal;
        line-height: 1.35;
        background: var(--beams-cobalt-bg);
        color: var(--beams-cobalt);
      }
      .beams-time-course-pop-top em.is-applied {
        background: var(--beams-sage-bg);
        color: var(--beams-sage);
      }
      .beams-time-course-pop-inner span {
        display: block;
        color: var(--beams-subtext);
        font-size: 11px;
        line-height: 1.38;
        overflow-wrap: anywhere;
      }
      .beams-time-course-pop-summary {
        color: var(--beams-text) !important;
        font-weight: 500;
      }
      .beams-pop-segment {
        padding-top: 2px;
        border-top: 1px dashed var(--beams-border);
      }
      .beams-pop-actions {
        margin-top: 6px;
        padding-top: 6px;
        border-top: 1px solid var(--beams-border);
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .beams-pop-actions button {
        min-height: 24px;
        padding: 0 7px;
        font-size: 11px;
      }
      .beams-pop-actions button.is-danger-subtle {
        color: var(--beams-danger) !important;
        border-color: var(--beams-danger-border) !important;
      }
      .beams-time-overflow {
        position: absolute;
        top: 2px;
        right: 2px;
        z-index: 8;
        pointer-events: auto;
      }
      .beams-time-overflow-toggle {
        min-width: 26px;
        min-height: 24px;
        border: 1px solid var(--beams-border-strong);
        border-radius: 4px;
        padding: 0 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
      }
      .beams-time-overflow-title {
        color: var(--beams-subtext);
        font-size: 11.5px;
        font-weight: 600;
        margin-bottom: 6px;
      }
      .beams-time-overflow-list {
        display: grid;
        gap: 5px;
      }
      .beams-time-overflow-entry {
        display: grid;
        gap: 2px;
        width: 100%;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        padding: 6px 8px;
        background: var(--beams-bg);
        color: var(--beams-text);
        text-align: left;
      }
      .beams-time-overflow-entry:hover {
        border-color: var(--beams-border-strong);
        background: var(--beams-panel);
      }
      .beams-time-overflow-entry-top {
        display: flex;
        align-items: flex-start;
        gap: 6px;
      }
      .beams-time-overflow-entry strong,
      .beams-time-overflow-entry span {
        display: block;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .beams-time-overflow-entry strong {
        flex: 1;
        font-size: 11.5px;
      }
      .beams-time-overflow-summary {
        color: var(--beams-text) !important;
        font-weight: 500;
      }
      .beams-time-overflow-entry em {
        flex: 0 0 auto;
        border-radius: 4px;
        padding: 1px 4px;
        background: var(--beams-accent-soft);
        color: var(--beams-subtext);
        font-size: 10px;
        font-style: normal;
        line-height: 1.35;
      }
      .beams-time-overflow-entry span {
        color: var(--beams-muted);
        font-size: 10.5px;
      }
      .beams-calendar-course-top {
        min-width: 0;
        display: flex;
        align-items: flex-start;
        gap: 3px;
      }
      .beams-calendar-course-top strong {
        min-width: 0;
        flex: 1;
      }
      .beams-calendar-course-top em {
        flex: 0 0 auto;
        border-radius: 3px;
        padding: 0 3px;
        background: rgba(255,255,255,.78);
        font-size: 9.5px;
        font-style: normal;
        line-height: 1.35;
      }
      .beams-time-course strong,
      .beams-time-course span {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .beams-time-course strong {
        font-size: 11px;
        font-weight: 600;
        line-height: 1.25;
      }
      .beams-time-course span {
        font-size: 10px;
        line-height: 1.25;
      }
      .beams-time-course .beams-calendar-course-code,
      .beams-time-course .beams-calendar-weeks {
        opacity: 0.9;
      }
      .beams-timetable-unscheduled {
        display: grid;
        gap: 5px;
        margin: 0 0 6px;
        border: 1px dashed var(--beams-border-strong);
        border-radius: 6px;
        padding: 6px 8px;
        background: var(--beams-panel);
        color: var(--beams-text);
      }
      .beams-unscheduled-title {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 6px;
        font-size: 12px;
      }
      .beams-unscheduled-title span {
        color: var(--beams-muted);
        font-size: 11px;
      }
      .beams-unscheduled-list {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
        gap: 5px;
      }
      .beams-unscheduled-course {
        border-left: 3px solid #2563eb;
        border-radius: 4px;
        padding: 5px 7px;
        background: var(--beams-cobalt-bg);
        color: #1e3a8a;
      }
      .beams-unscheduled-course.is-applied {
        border-left-color: #16a34a;
        background: var(--beams-sage-bg);
        color: #14532d;
      }
      .beams-unscheduled-course-top {
        min-width: 0;
        display: flex;
        align-items: flex-start;
        gap: 5px;
      }
      .beams-unscheduled-course-top strong {
        min-width: 0;
        flex: 1;
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
      .beams-unscheduled-course-top em {
        flex: 0 0 auto;
        border-radius: 4px;
        padding: 0 4px;
        background: rgba(255,255,255,.78);
        font-size: 10px;
        font-style: normal;
        line-height: 1.35;
      }
      .beams-unscheduled-course > span {
        display: block;
        margin-top: 2px;
        font-size: 11px;
        line-height: 1.35;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .beams-list {
        min-height: 0;
        flex: 1 1 auto;
        display: grid;
        align-content: start;
        grid-template-columns: repeat(auto-fit, minmax(330px, 1fr));
        gap: 10px;
        padding: 12px 14px 40px;
        overflow: auto;
      }
      .beams-card {
        display: flex;
        flex-direction: column;
        gap: 6px;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        padding: 11px 13px;
        margin-bottom: 0;
        background: var(--beams-bg);
        transition: border-color .12s ease;
      }
      .beams-card:hover {
        border-color: var(--beams-border-strong);
      }
      .beams-card.is-favorite {
        border-color: var(--beams-border-strong);
        background: var(--beams-fav-bg);
      }
      .beams-card.is-applied-card {
        box-shadow: inset 3px 0 0 #16a34a;
      }
      .beams-card.is-in-plan {
        box-shadow: inset 3px 0 0 #2563eb;
      }
      .beams-card.has-conflict:not(.is-favorite),
      .beams-card.has-applied-conflict,
      .beams-card.has-sandbox-conflict {
        border-color: var(--beams-danger-border);
      }
      .beams-card.is-preview-source {
        border-color: var(--beams-warning);
        background: var(--beams-preview-bg);
      }
      .beams-card.is-linked-focus {
        border-color: var(--beams-cobalt);
        box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.22);
      }
      .beams-card-main {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
      }
      .beams-course {
        min-width: 0;
        flex: 1;
      }
      .beams-course-title {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 6px;
      }
      .beams-course-title strong {
        min-width: 0;
        font-size: 13.5px;
        font-weight: 600;
        letter-spacing: -0.01em;
        color: var(--beams-text);
        overflow-wrap: anywhere;
      }
      .beams-course-code {
        font-size: 11.5px;
        color: var(--beams-muted);
      }
      .beams-meta {
        margin-top: 2px;
        font-size: 11.5px;
        line-height: 1.4;
        color: var(--beams-muted);
      }
      .beams-card-right {
        flex: 0 0 auto;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 3px;
      }
      .beams-capacity {
        flex: 0 0 auto;
        text-align: right;
        font-size: 11.5px;
        line-height: 1.3;
      }
      .beams-cb-link {
        display: inline-flex;
        align-items: center;
        font-size: 11px;
        line-height: 1.25;
        font-weight: 500;
        color: var(--beams-muted);
        text-decoration: none;
        white-space: nowrap;
      }
      .beams-cb-link:hover {
        text-decoration: underline;
        text-underline-offset: 2px;
      }
      .beams-cb-link.is-excellent { color: var(--beams-sage); }
      .beams-cb-link.is-good { color: var(--beams-cobalt); }
      .beams-cb-link.is-mixed { color: var(--beams-warning); }
      .beams-cb-link.is-low { color: var(--beams-danger); }
      .beams-cb-link.is-insufficient {
        color: var(--beams-muted);
        font-weight: 400;
      }
      .beams-capacity strong {
        display: block;
        font-size: 11.5px;
        font-weight: 600;
        white-space: nowrap;
      }
      .beams-capacity span {
        display: block;
        margin-top: 1px;
        color: var(--beams-muted);
        font-size: 10.5px;
        white-space: nowrap;
      }
      .beams-cap-dot {
        display: inline-block;
        width: 6px;
        height: 6px;
        border-radius: 50%;
        margin-right: 4px;
        vertical-align: 1px;
        background: var(--beams-muted);
      }
      .beams-capacity.is-open .beams-cap-dot { background: #16a34a; }
      .beams-capacity.is-open strong { color: var(--beams-sage); }
      .beams-capacity.is-tight .beams-cap-dot { background: #d97706; }
      .beams-capacity.is-tight strong { color: var(--beams-warning); }
      .beams-capacity.is-full .beams-cap-dot { background: #dc2626; }
      .beams-capacity.is-full strong { color: var(--beams-danger); }
      .beams-card-signals {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 6px;
      }
      .beams-sig {
        max-width: 100%;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        border-radius: 4px;
        padding: 1px 6px;
        font-size: 11px;
        line-height: 1.35;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .beams-sig-mute {
        border: 0 !important;
        background: transparent !important;
        color: inherit !important;
        opacity: 0.7;
        padding: 0 2px !important;
        min-height: 16px;
        font-size: 12px;
        line-height: 1;
      }
      .beams-sig-mute:hover {
        opacity: 1;
      }
      .beams-sig.is-applied {
        background: var(--beams-sage-bg);
        color: var(--beams-sage);
        font-weight: 500;
      }
      .beams-sig.is-staged {
        background: var(--beams-cobalt-bg);
        color: var(--beams-cobalt);
        font-weight: 500;
      }
      .beams-sig.is-time-conflict {
        background: var(--beams-danger-bg);
        color: var(--beams-danger);
        font-weight: 500;
      }
      .beams-sig.is-fav-conflict {
        background: var(--beams-warning-bg);
        color: var(--beams-warning);
      }
      .beams-sig.is-plan-required {
        background: var(--beams-warning-bg);
        color: var(--beams-warning);
        font-weight: 500;
      }
      .beams-sig.is-plan-match {
        background: var(--beams-accent-soft);
        color: var(--beams-subtext);
      }
      .beams-schedule {
        color: var(--beams-subtext);
        font-size: 11.5px;
        line-height: 1.45;
        overflow-wrap: anywhere;
      }
      .beams-sched-line {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .beams-time-empty {
        color: var(--beams-muted);
        font-size: 11.5px;
      }
      .beams-detail {
        font-size: 11.5px;
        color: var(--beams-muted);
      }
      .beams-detail summary {
        min-height: 24px;
        display: inline-flex;
        align-items: center;
        cursor: pointer;
        color: var(--beams-subtext);
        font-weight: 500;
      }
      .beams-detail-times {
        margin: 4px 0 6px;
        padding-left: 16px;
        color: var(--beams-subtext);
      }
      .beams-detail-times li + li {
        margin-top: 2px;
      }
      .beams-detail p {
        margin: 3px 0 0;
        overflow-wrap: anywhere;
      }
      .beams-detail p.beams-detail-cb {
        color: var(--beams-subtext);
      }
      .beams-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-top: auto;
        padding-top: 8px;
        border-top: 1px solid var(--beams-border-subtle);
      }
      .beams-actions button {
        min-height: 28px;
        padding: 0 9px;
        font-size: 12px;
      }
      .beams-actions .beams-star {
        margin-left: auto;
        width: 28px;
        min-width: 28px;
        min-height: 28px;
        padding: 0;
        font-size: 15px;
        line-height: 1;
      }
      .beams-actions button:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .beams-origin-action.is-enroll {
        background: var(--beams-accent) !important;
        border-color: var(--beams-accent) !important;
        color: var(--beams-accent-fg) !important;
        font-weight: 500;
      }
      .beams-origin-action.is-enroll:hover:not(:disabled) {
        background: var(--beams-accent-hover) !important;
      }
      .beams-origin-action.is-enroll.is-conflict-hint {
        background: var(--beams-danger-bg) !important;
        border-color: var(--beams-danger-border) !important;
        color: var(--beams-danger) !important;
      }
      .beams-origin-action.is-drop {
        border-color: var(--beams-danger-border) !important;
        color: var(--beams-danger) !important;
      }
      .beams-origin-action.is-detail,
      .beams-origin-action.is-teacher,
      .beams-origin-action.is-coursebench {
        background: var(--beams-panel) !important;
      }
      .beams-plan-toggle.is-active {
        border-color: var(--beams-cobalt-border) !important;
        color: var(--beams-cobalt) !important;
        background: var(--beams-cobalt-bg) !important;
      }
      .beams-empty,
      .beams-limit {
        margin: 12px 14px;
        border: 1px dashed var(--beams-border-strong);
        border-radius: 6px;
        padding: 14px;
        color: var(--beams-muted);
        background: var(--beams-bg);
      }
      .beams-back-top {
        position: absolute;
        right: 18px;
        bottom: 14px;
        z-index: 12;
        min-height: 30px;
        padding: 0 11px;
        border: 1px solid var(--beams-border-strong);
        border-radius: 999px !important;
        background: var(--beams-backtop-bg) !important;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
        font-size: 12px;
        font-weight: 500;
      }
      .beams-toast {
        position: fixed;
        right: 24px;
        bottom: 24px;
        z-index: 2147483001;
        padding: 9px 12px;
        border: 1px solid var(--beams-border-strong, #3f3f46);
        border-radius: 6px;
        background: #18181b;
        color: #f4f4f5;
        font-size: 12.5px;
        opacity: 0;
        transform: translateY(8px);
        transition: opacity 0.18s ease, transform 0.18s ease;
      }
      .beams-toast.is-visible {
        opacity: 1;
        transform: translateY(0);
      }
      dialog.beams-dialog {
        --beams-bg: #ffffff;
        --beams-panel: #fafaf8;
        --beams-text: #18181b;
        --beams-muted: #69675f;
        --beams-border: #e4e3dc;
        --beams-border-strong: #cbc9bf;
        --beams-accent: #18181b;
        --beams-accent-fg: #ffffff;
        --beams-danger: #b91c1c;
        --beams-danger-bg: #fef2f2;
        width: min(520px, calc(100vw - 32px));
        max-height: min(620px, calc(100vh - 36px));
        margin: auto;
        padding: 0;
        border: 1px solid var(--beams-border-strong);
        border-radius: 8px;
        background: var(--beams-bg);
        color: var(--beams-text);
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.34);
        font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      dialog.beams-dialog:not([open]) {
        display: none;
      }
      dialog.beams-dialog::backdrop {
        background: rgba(9, 9, 11, 0.56);
        backdrop-filter: blur(2px);
      }
      dialog.beams-dialog :is(button, input):focus-visible {
        outline: 2px solid var(--beams-accent);
        outline-offset: 2px;
      }
      .beams-confirm-head {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 14px;
        border-bottom: 1px solid var(--beams-border);
        background: var(--beams-panel);
      }
      .beams-confirm-head strong {
        min-width: 0;
        flex: 1;
        font-size: 15px;
      }
      .beams-confirm-close {
        width: 30px;
        height: 30px;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
        cursor: pointer;
        font-size: 18px;
        line-height: 1;
      }
      .beams-confirm-body {
        padding: 14px;
        overflow: auto;
      }
      .beams-dialog-field {
        display: grid;
        gap: 6px;
      }
      .beams-dialog-field span {
        color: var(--beams-muted);
        font-size: 12px;
      }
      .beams-dialog-input {
        width: 100%;
        height: 34px;
        padding: 0 10px;
        border: 1px solid var(--beams-border-strong);
        border-radius: 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
        font: inherit;
      }
      .beams-confirm-summary {
        margin: 0 0 12px;
        color: var(--beams-muted);
      }
      .beams-confirm-body dl {
        margin: 0;
        display: grid;
        gap: 8px;
      }
      .beams-confirm-body dl div {
        display: grid;
        grid-template-columns: 56px minmax(0, 1fr);
        gap: 10px;
      }
      .beams-confirm-body dt {
        color: var(--beams-muted);
      }
      .beams-confirm-body dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .beams-confirm-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding: 11px 14px;
        border-top: 1px solid var(--beams-border);
        background: var(--beams-bg);
      }
      .beams-confirm-actions button {
        min-width: 82px;
        min-height: 32px;
        padding: 0 12px;
        border: 1px solid var(--beams-border-strong);
        border-radius: 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
        cursor: pointer;
      }
      .beams-confirm-actions .is-primary {
        border-color: var(--beams-accent);
        background: var(--beams-accent);
        color: var(--beams-accent-fg);
      }
      .beams-confirm-actions .is-danger {
        border-color: var(--beams-danger);
        background: var(--beams-danger);
        color: #fff;
      }
      .beams-result-dialog.is-error .beams-confirm-head {
        background: var(--beams-danger-bg);
      }
      .beams-result-dialog.is-error .beams-confirm-head strong {
        color: var(--beams-danger);
      }
      .beams-result-message {
        margin: 0;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .beams-apply-list {
        margin: 12px 0 0;
        padding-left: 18px;
      }
      .beams-apply-list li + li {
        margin-top: 4px;
      }
      .beams-apply-list span {
        margin-left: 6px;
        color: var(--beams-muted);
      }
      #better-eams-panel.is-collapsed {
        left: 50%;
        width: calc(100vw - 8px);
        max-width: none;
        height: auto;
        margin-left: calc(-50vw + 4px);
        overflow: hidden;
      }
      #better-eams-panel.is-collapsed .beams-body {
        display: none;
      }
      #better-eams-panel.is-collapsed .beams-head {
        padding: 10px;
      }
      #better-eams-panel mark {
        background: #fde68a;
        color: #18181b;
        padding: 0 1px;
        border-radius: 2px;
      }
      #better-eams-portal,
      #better-eams-recovery {
        --beams-bg: #ffffff;
        --beams-text: #18181b;
        --beams-muted: #69675f;
        --beams-border: #e4e3dc;
        --beams-accent: #18181b;
        --beams-accent-fg: #ffffff;
        --beams-danger: #b91c1c;
        --beams-warning-bg: #fefce8;
        --beams-warning-border: #eab308;
        --beams-warning-fg: #7c2d12;
        box-sizing: border-box;
        position: relative;
        z-index: 2147482000;
        width: min(1080px, calc(100vw - 24px));
        margin: 10px auto;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        background: var(--beams-bg);
        color: var(--beams-text);
        box-shadow: 0 8px 24px rgba(24, 24, 27, 0.12);
        font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      }
      #better-eams-portal *,
      #better-eams-recovery * {
        box-sizing: border-box;
      }
      #better-eams-portal {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
      }
      .beams-portal-main,
      .beams-recovery-head {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .beams-portal-main strong,
      .beams-recovery-head strong {
        font-size: 15px;
      }
      .beams-portal-main strong span,
      .beams-recovery-head span,
      .beams-portal-main [data-role="portal-status"] {
        color: var(--beams-muted);
        font-size: 12px;
      }
      .beams-portal-actions,
      .beams-recovery-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      #better-eams-portal button,
      #better-eams-recovery button {
        height: 30px;
        border: 1px solid var(--beams-border);
        border-radius: 6px;
        padding: 0 10px;
        background: var(--beams-bg);
        color: var(--beams-text);
        cursor: pointer;
        font: inherit;
      }
      #better-eams-portal button:hover,
      #better-eams-recovery button:hover {
        border-color: var(--beams-accent);
      }
      #better-eams-portal button:disabled,
      #better-eams-recovery button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      #better-eams-portal [data-portal-action="refreshEnter"],
      #better-eams-recovery [data-recovery-action="freshEnter"] {
        border-color: var(--beams-accent);
        background: var(--beams-accent);
        color: var(--beams-accent-fg);
      }
      #better-eams-recovery {
        padding: 14px;
        border-color: var(--beams-warning-border);
        background: var(--beams-warning-bg);
      }
      #better-eams-recovery p {
        margin: 10px 0 12px;
        color: var(--beams-warning-fg);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      #better-eams-recovery p {
        margin: 10px 0 12px;
        color: #7c2d12;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .better-eams-active table {
        max-width: none !important;
      }
      .better-eams-legacy-hidden {
        display: none !important;
      }
      .better-eams-page-hidden {
        display: none !important;
      }
      .better-eams-legacy-hidden.better-eams-locate-reveal {
        display: block !important;
        margin: 10px 0 !important;
        outline: 2px solid rgba(24, 24, 27, 0.25);
        outline-offset: 2px;
      }
      .better-eams-active th {
        position: sticky;
        top: 0;
        z-index: 3;
      }
      .better-eams-active td,
      .better-eams-active th {
        white-space: normal !important;
        overflow-wrap: anywhere;
      }
      tr.better-eams-match {
        outline: 2px solid rgba(24, 24, 27, 0.3);
        outline-offset: -2px;
      }
      tr.better-eams-dim {
        opacity: 0.38;
      }
      tr.better-eams-flash {
        animation: better-eams-flash 1.8s ease;
      }
      @keyframes better-eams-flash {
        0%, 100% { background: transparent; }
        20%, 80% { background: #fef3c7; }
      }
      @media (max-width: 1120px) {
        #better-eams-panel {
          height: auto;
          min-height: 0;
          overflow: visible;
        }
        html.better-eams-full-app body {
          overflow: auto;
        }
        html.better-eams-full-app #better-eams-panel {
          min-height: 100vh;
          height: auto;
        }
        .beams-body {
          display: flex;
          flex-direction: column;
          overflow: visible;
        }
        .beams-left-pane {
          border-right: 0;
          border-bottom: 1px solid var(--beams-border);
        }
        .beams-left-pane,
        .beams-right-pane,
        .beams-timetable,
        .beams-list {
          overflow: visible;
        }
        .beams-list {
          flex: none;
        }
        .beams-controls {
          grid-template-columns: repeat(2, minmax(120px, 1fr));
        }
        .beams-page-meta {
          margin-left: 0;
        }
      }
      @media (max-width: 640px) {
        #better-eams-panel {
          left: 0;
          width: 100vw;
          height: auto;
          margin: 0;
          overflow: visible;
        }
        #better-eams-panel.is-collapsed {
          left: 0;
          width: 100vw;
          margin: 0;
        }
        .beams-controls {
          grid-template-columns: 1fr;
        }
        .beams-list {
          grid-template-columns: 1fr;
          padding: 10px 10px 36px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function tokenize(query) {
    return normalizeSearchText(query).split(/\s+/).filter(Boolean);
  }

  function buildSearchIndex(value) {
    const source = cleanText(value);
    if (!source) return { plain: "", compact: "", pinyinCompact: "", initials: "" };
    const cached = searchIndexCache.get(source);
    if (cached) return cached;

    const plain = normalizeSearchText(source);
    const compact = plain.replace(/\s+/g, "");
    const pinyinCompact = normalizeSearchText(convertSearchPinyin(source)).replace(/\s+/g, "");
    const initials = normalizeSearchText(convertSearchPinyinInitials(source)).replace(/\s+/g, "");
    const index = { plain, compact, pinyinCompact, initials };
    searchIndexCache.set(source, index);
    return index;
  }

  function isPinyinSupported(force = false) {
    if (!force && pinyinSupported !== null) return pinyinSupported;
    if (typeof Intl === "object" && Intl?.Collator) {
      pinyinCollator = new Intl.Collator(["zh-Hans-CN", "zh-CN"]);
      pinyinSupported = Intl.Collator.supportedLocalesOf(["zh-CN"]).length === 1;
    } else {
      pinyinSupported = false;
    }
    return pinyinSupported;
  }

  function pinyinTokenForChar(char) {
    if (!char) return { source: "", target: "", type: "unknown" };
    if (pinyinTokenCache.has(char)) return pinyinTokenCache.get(char);

    const token = { source: char, target: char, type: "unknown" };
    if (!isPinyinSupported()) {
      pinyinTokenCache.set(char, token);
      return token;
    }
    if (Object.prototype.hasOwnProperty.call(PINYIN_EXCEPTIONS, char)) {
      token.type = "pinyin";
      token.target = PINYIN_EXCEPTIONS[char];
      pinyinTokenCache.set(char, token);
      return token;
    }
    if (char.charCodeAt(0) < 256) {
      token.type = "latin";
      pinyinTokenCache.set(char, token);
      return token;
    }

    let offset = -1;
    let cmp = pinyinCollator.compare(char, PINYIN_UNIHANS[0]);
    if (cmp < 0) {
      pinyinTokenCache.set(char, token);
      return token;
    }
    if (cmp === 0) {
      offset = 0;
    } else {
      cmp = pinyinCollator.compare(char, PINYIN_UNIHANS[PINYIN_UNIHANS.length - 1]);
      if (cmp > 0) {
        pinyinTokenCache.set(char, token);
        return token;
      }
      if (cmp === 0) {
        offset = PINYIN_UNIHANS.length - 1;
      }
    }

    token.type = "pinyin";
    if (offset < 0) {
      let begin = 0;
      let end = PINYIN_UNIHANS.length - 1;
      while (begin <= end) {
        offset = Math.trunc((begin + end) / 2);
        cmp = pinyinCollator.compare(char, PINYIN_UNIHANS[offset]);
        if (cmp === 0) break;
        if (cmp > 0) begin = offset + 1;
        else end = offset - 1;
      }
    }
    if (cmp < 0) offset -= 1;

    token.target = PINYIN_PINYINS[offset] || char;
    if (!PINYIN_PINYINS[offset]) token.type = "unknown";
    pinyinTokenCache.set(char, token);
    return token;
  }

  function convertSearchPinyin(value) {
    return asText(value).split("").map((char) => {
      const token = pinyinTokenForChar(char);
      return token.type === "pinyin" ? token.target.toLowerCase() : token.target;
    }).join("");
  }

  function convertSearchPinyinInitials(value) {
    return asText(value).split("").map((char) => {
      const token = pinyinTokenForChar(char);
      if (token.type === "pinyin") return token.target[0]?.toLowerCase() || "";
      if (token.type === "latin") return token.target.toLowerCase();
      return token.target;
    }).join("");
  }

  function normalizeSearchText(value) {
    return asText(value).toLowerCase().replace(/\s+/g, " ").trim();
  }

  function cleanText(value) {
    return asText(value).replace(/\s+/g, " ").trim();
  }

  function asText(value) {
    return value == null ? "" : String(value).trim();
  }

  function toNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }

  function uniqueValues(values, sorter) {
    const unique = [...new Set(values.map(asText).filter(Boolean))];
    return unique.sort(sorter || ((a, b) => a.localeCompare(b, "zh-Hans-CN")));
  }

  function numericCompare(a, b) {
    return Number(a) - Number(b);
  }

  function readJson(key, fallback) {
    try {
      const storage = getLocalStorage();
      if (!storage) return fallback;
      const value = storage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      const storage = getLocalStorage();
      if (storage) storage.setItem(key, JSON.stringify(value));
    } catch (_) {}
  }

  function getLocalStorage() {
    try {
      return getPageWindow().localStorage || window.localStorage;
    } catch (_) {
      return null;
    }
  }

  function escapeHtml(value) {
    return asText(value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function cssEscape(value) {
    const text = asText(value);
    if (window.CSS && typeof window.CSS.escape === "function") {
      return window.CSS.escape(text);
    }
    return text.replace(/["\\\]\[]/g, "\\$&");
  }

  function escapeRegExp(value) {
    return asText(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
})();
