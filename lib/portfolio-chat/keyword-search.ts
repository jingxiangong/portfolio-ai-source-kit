import { create, insert, search } from "@orama/orama";
import type { PortfolioChunk } from "../portfolio-knowledge";

type Language = PortfolioChunk["language"];
const segmenters = {
  en: new Intl.Segmenter("en", { granularity: "word" }),
  zh: new Intl.Segmenter("zh", { granularity: "word" }),
  ja: new Intl.Segmenter("ja", { granularity: "word" }),
};

// Phrase aliases describe broad section topics. Keep concrete technologies,
// measurements and other queried details as separate exact terms.
const topicAliases: [RegExp, string][] = [
  [/\b(?:functionalit(?:y|ies)|functions?|capabilit(?:y|ies)|features?|what (?:it|this) does)\b|功能|特性|機能/gu, "feature"],
  [/\b(?:tech(?:nical|nology)? stack|technologies|technology|tools and technologies)\b|技[术術][栈棧]|使用技術|技術スタック|技术|技術/gu, "technology"],
  [/\b(?:systems? architecture|architectures?|system design)\b|架[构構]|アーキテクチャ|システム構成/gu, "architecture"],
  [/\b(?:(?:design|research) process|(?:(?:research|design) )?(?:methods?|techniques?)|methodolog(?:y|ies)|fieldwork)\b|研究方法|调查方法|調查方法|调研方法|調研方法|研究手法|設計プロセス|設計手法|方法論|方法/gu, "method"],
  [/\b(?:(?:research|experiment|study)\s+)?(?:findings?|outcomes?|results?)\b|[结結]果|研究成果|実験結果|所見/gu, "outcome"],
  [/\b(?:academic background|educational background|education)\b|教育[经經][历歷]|教育背景|学历|學歷|学歴|教育/gu, "education"],
  [/\b(?:skills?|expertise|competenc(?:e|ies))\b|技能|专长|專長|スキル|専門分野/gu, "skill"],
  [/\b(?:work history|professional experience|work experience|employment history|career history)\b|工作[经經][历歷]|职业经历|職業經歷|職歴|職務経験/gu, "experience"],
  [/\b(?:publications?|(?:research|academic) papers?)\b|论文|論文|出版物|发表成果|発表論文/gu, "publication"],
];
const topicTerms = new Set(topicAliases.map(([, term]) => term));
const grammar = new Set((
  "a an the and or for in on of at to from by with as about between during is was were are be been being do does did " +
  "can could would should will what which who where when how why it its this that these those they their them you your me " +
  "he his she her tell explain describe please show share more have has had offer offers provide provides use uses used " +
  "using there any some project projects both respectively listed " +
  "它 他 她 其 此 该 該 这 這 那 这个 這個 有 是 在 的 吗 嗎 呢 了 如何 怎么 怎麼 何 什么 什麼 哪 哪些 有哪些 使用 " +
  "それ これ その この どの どんな どれ どう よう な の に は が も を と で て する し か あり あります ありま すか " +
  "でした です ます ました 使 い って いま した 使う 使用 利用"
).split(" "));

function textLanguage(text: string): Language {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja";
  return /\p{Script=Han}/u.test(text) ? "zh" : "en";
}

function singular(word: string): string {
  if (/^[a-z]{2,}[^aeiou]ies$/u.test(word)) return word.slice(0, -3) + "y";
  if (/^[a-z]+(?:ch|sh|ss|x|z)es$/u.test(word)) return word.slice(0, -2);
  if (word.length > 3 && /^[a-z]+s$/u.test(word) && !/(?:ss|us|is|ous|news|series)$/u.test(word)) return word.slice(0, -1);
  return word;
}

export function keywordTerms(text: string, language = textLanguage(text)) {
  let normalized = text.normalize("NFKC").toLowerCase().replace(/[’‘]/gu, "'");
  normalized = normalized.replace(/\bwhat's\b/gu, "what is")
    .replace(/\bhow many\b/gu, " ")
    .replace(/\b(?:is|are|were) available\b|\b(?:list|name) (?:the|its)\b/gu, " ")
    .replace(/\btest(?:s|ed|ing)\b/gu, "test")
    .replace(/(?:どのような|どのように|について|教えてください|使っていますか|使いましたか|がありますか|は何ですか|是什么|是什麼)/gu, " ");
  for (const [alias, topic] of topicAliases) normalized = normalized.replace(alias, ` ${topic} `);
  normalized = normalized.replace(/\b(?:main|key|core) (?=(?:feature|skill|technology)\b)/gu, "");

  const words: string[] = [];
  for (const part of segmenters[language].segment(normalized)) {
    if (!part.isWordLike) continue;
    const trailing = /^[+#]+/u.exec(normalized.slice(part.index + part.segment.length))?.[0] ?? "";
    const leading = normalized[part.index - 1] === "." && !/[\p{L}\p{N}]/u.test(normalized[part.index - 2] ?? "") ? "." : "";
    const word = singular(leading + part.segment.replace(/'s$/u, "") + trailing);
    if (word && !grammar.has(word) && !grammar.has(part.segment)) words.push(word);
  }
  return words;
}

function bodyOf(chunk: PortfolioChunk) {
  const heading = chunk.sectionTitle + "\n";
  return chunk.content.startsWith(heading) ? chunk.content.slice(heading.length) : chunk.content.slice(chunk.content.indexOf("\n") + 1);
}

function createIndex() {
  // Normalize once and supply the same tokens to Orama and the evidence check.
  // Default word splitting would conflate C, C++ and C#.
  const tokenizer = { language: "english", normalizationCache: new Map<string, string>(), tokenize: (value: string) => value.split(" ").filter(Boolean) };
  return create({ schema: { chunkId: "string", project: "enum", body: "string", section: "string", title: "string" }, components: { tokenizer } });
}

type IndexedChunk = { body: string[]; section: string[]; related: string[] };
type Indexes = { key: string; languages: Map<Language, ReturnType<typeof createIndex>>; fields: Map<string, IndexedChunk> };
let indexes: Indexes | undefined;

function relatedTerms(body: string, section: string[]) {
  const related: string[] = [];
  if (/\b(?:users|visitors|members|readers) can\s+\w|\blets\s+(?:users|visitors|people|members)\s+\w/u.test(body.toLowerCase())) related.push("feature");
  // An Architecture heading helps a stack question only if its passage
  // explicitly attributes technology to the implementation.
  const namesTechnology = /\b(?:(?:[Bb]uilt|[Dd]eveloped)\s+(?:with|using)|(?:[Ii]mplemented|[Ww]ritten)\s+(?:with|in|using)|[Uu]ses|[Uu]sing|[Rr]uns on)\s+[A-Z][\w+#.]*|采用\s*[A-Za-z]|[A-Za-z][\w+#.]*\s*(?:を使用|を使)/u;
  if (section.includes("architecture") && namesTechnology.test(body)) related.push("technology");
  return related;
}

function keywordIndexes(key: string, chunks: PortfolioChunk[]) {
  if (indexes?.key === key) return indexes;
  const languages: Indexes["languages"] = new Map();
  const fields: Indexes["fields"] = new Map();
  for (const chunk of chunks) {
    let index = languages.get(chunk.language);
    if (!index) {
      index = createIndex();
      languages.set(chunk.language, index);
    }
    const body = bodyOf(chunk);
    const section = keywordTerms(chunk.sectionTitle, chunk.language);
    const bodyTerms = keywordTerms(body, chunk.language);
    const related = relatedTerms(body, section);
    fields.set(chunk.chunkId, { body: bodyTerms, section, related });
    insert(index, { chunkId: chunk.chunkId, project: chunk.projectId ?? "", body: [...bodyTerms, ...related].join(" "),
      section: section.join(" "), title: keywordTerms(chunk.pageTitle, chunk.language).join(" ") });
  }
  indexes = { key, languages, fields };
  return indexes;
}

export async function rankKeywordMatches(chunks: PortfolioChunk[], candidates: PortfolioChunk[], key: string, query: string, projects: string[]) {
  const language = textLanguage(query);
  const phrase = keywordTerms(query, language);
  const wanted = [...new Set(phrase)];
  const scores = new Map<string, number>();
  if (!wanted.length || wanted.length > 64) return scores;
  const normalizedPhrase = ` ${phrase.join(" ")} `;

  const { languages, fields } = keywordIndexes(key, chunks);
  const allowed = new Set(candidates.map(chunk => chunk.chunkId));
  for (const [sourceLanguage, index] of languages) {
    const results = await search(index, { term: wanted.join(" "), properties: ["body", "section", "title"],
      boost: { body: 1, section: 1.3, title: 0.35 }, ...(projects.length ? { where: { project: { in: projects } } } : {}),
      mode: "fulltext", limit: chunks.length, threshold: 1 });
    const best = results.hits[0]?.score ?? 0;
    for (const { document, score } of results.hits) {
      if (!allowed.has(document.chunkId)) continue;
      const { body, section, related } = fields.get(document.chunkId)!;
      const bodySet = new Set(body);
      const sectionSet = new Set(section);
      const headingPhrase = ` ${section.join(" ")} `.includes(normalizedPhrase);
      const bodyMatches = wanted.filter(word => bodySet.has(word)).length;
      // A matching section can name a topic without restating it in every
      // paragraph. Page titles alone never qualify a passage.
      const sectionEvidence = headingPhrase || bodyMatches > 0;
      if (!wanted.every(word => bodySet.has(word) || sectionSet.has(word) && (sectionEvidence || topicTerms.has(word)) ||
          topicTerms.has(word) && related.includes(word))) continue;

      const bodyCoverage = bodyMatches / wanted.length;
      const bodyPhrase = phrase.length > 1 && ` ${body.join(" ")} `.includes(normalizedPhrase);
      const headedTopic = wanted.every(word => topicTerms.has(word) && sectionSet.has(word));
      scores.set(document.chunkId, 1 + Number(bodyPhrase) * 2 + Number(headedTopic) * 1.25 + bodyCoverage +
        Number(headingPhrase) * 0.25 + Number(language === sourceLanguage) * 0.15 + (best > 0 ? score / best * 0.25 : 0));
    }
  }
  return scores;
}
