// ============================================
// 药品信息查询 App - Main Application
// ============================================

const { createApp, ref, computed, watch, nextTick, onMounted } = Vue;

// --- Data Loading ---
const drugData = ref([]);
let fuseInstance = null;
let dataLoaded = false;

async function loadDrugData() {
  try {
    let data;
    if (typeof INLINE_DRUG_DATA !== "undefined" && INLINE_DRUG_DATA) {
      data = INLINE_DRUG_DATA;
    } else {
      const base = APP_CONFIG.basePath || "";
      const resp = await fetch(base + "data/drugs.json");
      data = await resp.json();
    }
    drugData.value = data;
    dataLoaded = true;

    fuseInstance = new Fuse(data, {
      keys: [
        { name: "name", weight: 10 },
        { name: "genericName", weight: 8 },
        { name: "enName", weight: 5 },
        { name: "summary", weight: 6 },
        { name: "manufacturer", weight: 3 },
        { name: "category", weight: 4 },
        { name: "sections.prescribing_info.content.indications.body", weight: 5 },
        { name: "sections.prescribing_info.content.dosage.body", weight: 3 },
        { name: "sections.prescribing_info.content.adverse_reactions.body", weight: 3 },
        { name: "sections.prescribing_info.content.contraindications.body", weight: 4 },
        { name: "sections.faq.content.*.question", weight: 5 },
        { name: "sections.faq.content.*.answer", weight: 4 }
      ],
      threshold: 0.4,
      includeScore: true,
      minMatchCharLength: 1
    });
  } catch (e) {
    console.error("Failed to load drug data:", e);
  }
}

// --- Categories ---
function getCategories() {
  const cats = {};
  drugData.value.forEach(d => {
    if (!cats[d.category]) cats[d.category] = { count: 0, icon: getCategoryIcon(d.category) };
    cats[d.category].count++;
  });
  const result = Object.entries(cats).map(([name, info]) => ({ name, count: info.count, icon: info.icon }));
  result.unshift({ name: "全部", count: drugData.value.length, icon: "\uD83D\uDCC1" });
  return result;
}

function getCategoryIcon(category) {
  const iconMap = {
    "\u6297\u8840\u5C0F\u677F\u836F": "\uD83E\uDE78",
    "\u5FC3\u8840\u7BA1\u7CFB\u7EDF": "\u2764\uFE0F",
    "\u8D28\u5B50\u6CF5\u6291\u5236\u5242": "\uD83D\uDD2C",
    "\u6D88\u5316\u7CFB\u7EDF": "\uD83C\uDFE5",
    "\u53E3\u670D\u964D\u7CD6\u836F": "\uD83D\uDC89",
    "\u5185\u5206\u6CCC\u7CFB\u7EDF": "\u2696\uFE0F"
  };
  for (const [key, icon] of Object.entries(iconMap)) {
    if (category.includes(key)) return icon;
  }
  return "\uD83D\uDC8A";
}

// --- App Component ---
const App = {
  setup() {
    const hasScroll = ref(false);
    const showSearch = ref(false);
    const searchQuery = ref("");
    const searchResults = ref([]);
    const searchInput = ref(null);
    const currentRoute = ref("home");
    const activeCategory = ref("全部");
    const activeSection = ref("");
    const currentDrugId = ref("");
    const toast = ref({ show: false, message: "", timer: null });

    function showToast(msg, duration) {
      duration = duration || 2500;
      if (toast.value.timer) clearTimeout(toast.value.timer);
      toast.value.message = msg;
      toast.value.show = true;
      toast.value.timer = setTimeout(() => { toast.value.show = false; }, duration);
    }

    // Chat state
    const chatMessages = ref([]);
    const chatInput = ref("");
    const isThinking = ref(false);
    const apiKeyInput = ref("");
    const apiKeySet = ref(!!localStorage.getItem("deepseek_api_key"));

    const pageTitle = computed(() => {
      if (currentRoute.value === "home") return "海鲸药品信息查询";
      if (currentRoute.value === "detail" && currentDrug.value) return currentDrug.value.name;
      if (currentRoute.value === "chat") return "AI 药品助手";
      return "海鲸药品信息查询";
    });

    const filteredDrugs = computed(() => {
      if (activeCategory.value === "全部") return drugData.value;
      return drugData.value.filter(d => d.category === activeCategory.value);
    });

    const currentDrug = computed(() => {
      return drugData.value.find(d => d.id === currentDrugId.value) || null;
    });

    const currentSectionObj = computed(() => {
      if (!currentDrug.value || !activeSection.value) return null;
      return currentDrug.value.sections[activeSection.value] || null;
    });

    const categories = computed(() => getCategories());

    function toggleChat() {
      if (currentRoute.value === "chat") {
        currentRoute.value = "home";
        return;
      }
      currentRoute.value = "chat";
      if (chatMessages.value.length === 0) {
        chatMessages.value.push({
          role: "assistant",
          text: "您好，欢迎来到海鲸药业学术支持查询小工具。我是AI学习助手，回答范围限定于公司内部上传的资料库（产品资料、临床数据、学术文献等），确保信息的准确与合规。请问有什么可以帮您？",
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        });
      }
      nextTick(() => {
        const c = document.querySelector(".chat-messages");
        if (c) c.scrollTop = c.scrollHeight;
      });
    }

    function saveApiKey() {
      const key = apiKeyInput.value.trim();
      if (!key) return;
      localStorage.setItem("deepseek_api_key", key);
      apiKeySet.value = true;
      apiKeyInput.value = "";
    }

    function changeApiKey() {
      localStorage.removeItem("deepseek_api_key");
      apiKeySet.value = false;
    }

    async function sendMessage() {
      const text = chatInput.value.trim();
      if (!text || isThinking.value) return;
      chatMessages.value.push({ role: "user", text: text, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
      chatInput.value = "";
      isThinking.value = true;
      nextTick(() => { const c = document.querySelector(".chat-messages"); if (c) c.scrollTop = c.scrollHeight; });
      try {
        const answer = await callDeepSeek(text);
        chatMessages.value.push({ role: "assistant", text: answer, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
      } catch (e) {
        chatMessages.value.push({ role: "assistant", text: "? " + e.message, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
      }
      isThinking.value = false;
      nextTick(() => { const c = document.querySelector(".chat-messages"); if (c) c.scrollTop = c.scrollHeight; });
    }

    async function callDeepSeek(question) {
      const apiKey = localStorage.getItem("deepseek_api_key");
      if (!apiKey) throw new Error("请先设置 API Key");
      const drugContext = JSON.stringify(drugData.value, null, 2);
      let fullTextContext = "";
      if (drugData.value && drugData.value.length > 0) {
        fullTextContext = drugData.value.map(function(d) {
          return "===== " + d.name + " =====\n" + (d.fullText || "") + "\n";
        }).join("\n");
      }
      const systemPrompt = "你是一个专业的药品信息助手。你的知识来源仅限于以下提供的药品数据库。\n\n规则：\n1. 只基于提供的药品数据回答问题，不要编造信息\n2. 如果问题涉及的数据不在数据库中，明确告知用户\n3. 回答时标注信息来源（引用具体药品名称）\n4. 涉及用药建议时，提醒用户以最新版药品说明书为准\n5. 用中文回答，语言简洁清晰\n6. 可以使用**加粗**强调关键信息\n\n药品数据库全文信息：\n" + fullTextContext + "\n\n结构化数据参考：\n" + drugContext;
      const history = chatMessages.value.slice(0, -1).map(m => ({ role: m.role === "user" ? "user" : "assistant", content: m.text }));
      const resp = await fetch("https://api.deepseek.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
        body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "system", content: systemPrompt }, ...history, { role: "user", content: question }], temperature: 0.3, max_tokens: 2000 })
      });
      if (!resp.ok) { const err = await resp.text(); throw new Error("API 错误 (" + resp.status + "): " + err); }
      const data = await resp.json();
      return data.choices[0].message.content;
    }

    // Voice input
    const isRecording = ref(false);
    let recognition = null;

    function startVoice() {
      try {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
          // 移动端/不支持API的浏览器：聚焦输入框，使用系统键盘自带听写
          document.querySelector(".chat-input")?.focus();
          showToast("请使用手机键盘自带的语音输入键");
          return;
        }
        if (isRecording.value) {
          recognition.stop();
          isRecording.value = false;
          return;
        }
        recognition = new SpeechRecognition();
        recognition.lang = "zh-CN";
        recognition.continuous = false;
        recognition.interimResults = false;

        recognition.onresult = function(event) {
          const text = event.results[0][0].transcript;
          chatInput.value = text;
          isRecording.value = false;
          // 自动发送
          sendMessage();
        };

        recognition.onerror = function() {
          isRecording.value = false;
        };

        recognition.onend = function() {
          isRecording.value = false;
        };

        recognition.start();
        isRecording.value = true;
      } catch(e) {
        isRecording.value = false;
        showToast("语音识别启动失败: " + e.message);
      }
    }
    function filterByCategory(cat) {
      activeCategory.value = cat;
    }

    function viewDrug(id) {
      currentDrugId.value = id;
      const drug = drugData.value.find(d => d.id === id);
      const keys = Object.keys(drug?.sections || {});
      activeSection.value = keys[0] || "";
      currentRoute.value = "detail";
      scrollToTop();
    }

    function goBack() {
      if (currentRoute.value === "chat") {
        currentRoute.value = "home";
      }
      if (currentRoute.value === "detail") {
        currentRoute.value = "home";
        currentDrugId.value = "";
        activeSection.value = "";
        window.scrollTo({ top: 0, behavior: "instant" });
      }
    }
    function scrollToTop() {
      window.scrollTo({ top: 0, behavior: "instant" });
    }

    function renderMarkdown(text) {
      if (!text) return "";
      // Normalize newlines: replace literal \n with actual newlines
      text = text.replace(/\\n/g, "\n");
      let html = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      const lines = html.split("\n");
      // 去掉 Markdown 标题标记（# ## ### 等），直接保留标题文字作为普通段落
      for (let li = 0; li < lines.length; li++) {
        lines[li] = lines[li].replace(/^#+\s+/, "");
      }
      const blocks = [];
      let i = 0;
      while (i < lines.length) {
        const line = lines[i].trim();
        if (!line) { i++; continue; }
        if (line.startsWith("|") && line.endsWith("|") && line.length > 2) {
          const tableRows = [];
          while (i < lines.length) {
            const l = lines[i].trim();
            if (!l.startsWith("|")) break;
            const cells = l.split("|").filter(c => c.trim());
            if (cells.length > 0 && cells.every(c => /^[\s:-]+$/.test(c.trim()))) { i++; continue; }
            tableRows.push(l); i++;
          }
          let tableHtml = "<table>";
          if (tableRows.length > 0) {
            const headers = tableRows[0].split("|").filter(c => c.trim());
            if (headers.length > 0) {
              tableHtml += "<thead><tr>" + headers.map(h => "<th>" + h.trim() + "</th>").join("") + "</tr></thead>";
            }
            if (tableRows.length > 1) {
              tableHtml += "<tbody>";
              for (let r = 1; r < tableRows.length; r++) {
                const cells = tableRows[r].split("|").filter(c => c.trim());
                tableHtml += "<tr>" + cells.map(c => "<td>" + c.trim() + "</td>").join("") + "</tr>";
              }
              tableHtml += "</tbody>";
            }
          }
          tableHtml += "</table>";
          blocks.push(tableHtml);
          continue;
        }
        if (/^\d+[\.\u3002]\s/.test(line)) {
          const listItems = [];
          while (i < lines.length) {
            const l = lines[i].trim();
            if (/^\d+[\.\u3002]\s/.test(l)) { listItems.push("<li>" + l.replace(/^\d+[\.\u3002]\s/, "") + "</li>"); i++; }
            else break;
          }
          blocks.push("<ol>" + listItems.join("") + "</ol>");
          continue;
        }
        if (/^[-*\u2022]\s/.test(line)) {
          const listItems = [];
          while (i < lines.length) {
            const l = lines[i].trim();
            if (/^[-*\u2022]\s/.test(l)) { listItems.push("<li>" + l.replace(/^[-*\u2022]\s/, "") + "</li>"); i++; }
            else break;
          }
          blocks.push("<ul>" + listItems.join("") + "</ul>");
          continue;
        }
        const paraLines = [];
        while (i < lines.length) {
          const l = lines[i].trim();
          if (!l) break;
          if (l.startsWith("|") || /^\d+[\.\u3002]\s/.test(l) || /^[-*\u2022]\s/.test(l)) break;
          paraLines.push(l); i++;
        }
        if (paraLines.length > 0) blocks.push("<p>" + paraLines.join("<br>") + "</p>");
      }
      return blocks.join("\n");
    }

    function onScroll() { hasScroll.value = window.scrollY > 5; }

    function handlePopState() {
      if (currentRoute.value === "detail") {
        currentRoute.value = "home";
        currentDrugId.value = "";
        activeSection.value = "";
      } else if (showSearch.value) {
        showSearch.value = false;
        searchQuery.value = "";
        searchResults.value = [];
      }
    }

    onMounted(() => {
      loadDrugData();
      window.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("popstate", handlePopState);
    });

    return {
      hasScroll, showSearch, searchQuery, searchResults, searchInput,
      currentRoute, activeCategory, activeSection, currentDrugId, toast,
      pageTitle, filteredDrugs, currentDrug, currentSectionObj, categories,
      filterByCategory, viewDrug, goBack, renderMarkdown, scrollToTop,
      toggleChat, sendMessage, chatMessages, chatInput,
      isThinking, apiKeyInput, apiKeySet, saveApiKey, changeApiKey,
      showToast, isRecording, startVoice
    };
  }
};

const app = createApp(App);
app.mount("#app");

