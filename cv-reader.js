// Reads the text of a CV in the browser and picks out the candidate's details.
// A detail that cannot be found with reasonable confidence is left empty.
window.CVReader = (() => {
  const PDF_LIBRARY = './lib/pdfjs/pdf.min.mjs'; // pdfjs-dist 6.5.438, relative to this file
  const PDF_WORKER = new URL('lib/pdfjs/pdf.worker.min.mjs', document.currentScript.src).href;
  const MAX_PAGES = 15;

  const words = (list) => new Set(list.trim().split(/\s+/));

  // Words that are never part of a person's name. They also mark where a name ends.
  const NOT_NAME = words(`
    cv cvs c.v c.v. resume resumes résumé curriculum vitae profile biodata bio data final updated update latest new old copy
    draft scan scanned img image photo document whatsapp file pdf doc docx word cover letter application applicant candidate name personal details information contact
    executive chief financial officer cfo ceo coo cto cio chro gm agm dgm vp svp evp md president vice director head
    manager management managing general assistant associate senior junior sr lead leader principal deputy group suite
    strategic strategy advisor adviser consultant consulting specialist expert professional analyst engineer engineering
    developer designer architect administrator admin coordinator supervisor accountant accounts accounting auditor audit
    controller comptroller finance financial treasurer treasury taxation tax banking human resources hr recruiter
    operations operation procurement supply chain sales marketing business development project projects program it
    software hardware network technology technical production quality construction manufacturing internee intern trainee
    secretary clerk teacher lecturer professor doctor nurse driver technician
    fca aca acca fcca fcma acma cma ca cpa cfa cia cisa cgma cga pmp mba emba bba mphil phd msc bsc bcom mcom llb llm
    ms bs ma ba m.com b.com m.sc b.sc ph.d dpa dipifr ifrs gaap erp sap chartered certified member fellow qualified
    big4 big university college school institute academy limited ltd pvt private llc llp inc corp corporation company co
    industries enterprises holdings associates bank foundation hospital services solutions technologies systems
    pakistan pak lahore lhr karachi khi islamabad isb rawalpindi faisalabad multan peshawar sialkot gujranwala quetta
    punjab sindh dubai uae ksa saudi arabia riyadh jeddah doha qatar oman kuwait bahrain london uk usa canada
    education experience summary objective skills career employment work history qualifications qualification
    certifications certification achievements accomplishments references languages interests hobbies about me overview
    introduction top key core competencies address phone mobile email linkedin github www http page of and the for with
    in at to from by an is are my on as january february march april june july august september october november december
    jan feb mar apr jun jul aug sep sept oct nov dec fy present current date birth
    leadership innovation communication planning reporting analysis budgeting forecasting compliance risk control
    microsoft office excel advanced english urdu gender male female married single nationality status father husband
  `);
  // Lines containing these are organisations or headings, never the candidate's name
  const NOT_NAME_LINE = /\b(?:university|college|school|institute|limited|ltd|pvt|company|bank|industries|holdings|street|road|town|block|sector|house|father|husband|reference|references|curriculum vitae of the)\b/i;

  const titleCase = (word) => (word.length > 1 && (word === word.toUpperCase() || word === word.toLowerCase())
    ? word.toLowerCase().replace(/(^|[-'’.])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase())
    : word);

  // Runs of consecutive words that could be a name, e.g. "Shariq Khan" in "Executive Resume Shariq Khan Group CFO"
  function nameRuns(text, extraStops = new Set()) {
    const runs = [];
    let run = [];
    const end = () => { if (run.length) runs.push(run); run = []; };
    // "Khan-Resume" is two words, "Al-Farooq" is one
    const parts = String(text).split(/([\s_]+|[,|•·;:/\\()[\]{}+&@]+|\s[-–—]+|[-–—]+\s)/)
      .flatMap((part) => (part && part.split('-').some((piece) => NOT_NAME.has(piece.toLowerCase())) ? part.split('-') : [part]));
    for (const part of parts) {
      if (!part || /^[\s_]+$/.test(part)) continue;
      const word = part.replace(/^[.'’-]+|['’-]+$/g, '');
      const plain = word.toLowerCase();
      const isName = /^\p{L}[\p{L}\p{M}.'’-]*$/u.test(word)
        && !NOT_NAME.has(plain) && !NOT_NAME.has(plain.replace(/\./g, '')) && !extraStops.has(plain);
      if (isName) run.push(titleCase(word)); else end();
    }
    end();
    // A lone initial is not a name
    return runs.filter((r) => r.some((word) => word.replace(/\./g, '').length > 2)).map((r) => r.slice(0, 5));
  }

  function stopsFor(positionTitles) {
    return new Set(positionTitles.join(' ').toLowerCase().split(/[^\p{L}]+/u).filter((word) => word.length > 1));
  }

  function nameFromFilename(filename, positionTitles = []) {
    let base = String(filename || '').replace(/\.[^/.]+$/, '');
    if (!/[\s_]/.test(base)) base = base.replace(/-/g, ' '); // Ali-Raza-CV
    base = base.replace(/([\p{Ll}])(\p{Lu})/gu, '$1 $2');     // AliRazaCV
    const runs = nameRuns(base.replace(/\([^)]*\)?/g, ' , '), stopsFor(positionTitles));
    return (runs.find((run) => run.length > 1) || runs[0] || []).join(' ');
  }

  // ---- Text -------------------------------------------------------------------------------

  let pdfLibrary = null;
  function loadPdfLibrary() {
    pdfLibrary ||= import(PDF_LIBRARY).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
      return lib;
    }).catch((error) => {
      pdfLibrary = null; // allow another try, for example after a connection problem
      throw error;
    });
    return pdfLibrary;
  }

  async function readPdf(bytes) {
    const lib = await loadPdfLibrary();
    const task = lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: true, verbosity: 0 });
    try {
      const pdf = await task.promise;
      const lines = [];
      for (let number = 1; number <= Math.min(pdf.numPages, MAX_PAGES); number++) {
        const page = await pdf.getPage(number);
        const { items } = await page.getTextContent();
        let line = null;
        const end = () => {
          if (line?.text.trim()) lines.push({ text: line.text, size: line.size, page: number });
          line = null;
        };
        for (const item of items) {
          if (typeof item.str !== 'string') continue;
          const [, , , , x, y] = item.transform;
          const size = item.height || Math.hypot(item.transform[2], item.transform[3]);
          if (item.str) {
            if (line && Math.abs(line.y - y) > Math.max(size, line.size) * 0.5) end();
            // Text further left, or far to the right, belongs to another column
            if (line && item.str.trim() && (x < line.end - size * 2 || x - line.end > size * 4)) end();
            if (!line) line = { text: '', size, y, end: x };
            const gap = x - line.end;
            if (line.text && gap > size * 0.15 && !/\s$/.test(line.text) && !/^\s/.test(item.str)) line.text += ' ';
            line.text += item.str;
            if (item.str.trim()) line.size = Math.max(line.size, size);
            line.end = x + item.width;
          }
          if (item.hasEOL) end();
        }
        end();
        page.cleanup();
      }
      return lines;
    } finally {
      await task.destroy();
    }
  }

  async function unzip(bytes, wanted) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('This Word file is damaged.');
    const files = {};
    let at = view.getUint32(end + 16, true);
    for (let left = view.getUint16(end + 10, true); left > 0 && view.getUint32(at, true) === 0x02014b50; left--) {
      const method = view.getUint16(at + 10, true);
      const size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      const header = view.getUint32(at + 42, true);
      if (wanted.test(name)) {
        const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
        const data = bytes.subarray(start, start + size);
        files[name] = method === 0 ? new TextDecoder().decode(data)
          : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      }
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return files;
  }

  async function readDocx(bytes) {
    const files = await unzip(bytes, /^word\/(?:header\d*|document)\.xml$/);
    const names = Object.keys(files).sort((a, b) => b.localeCompare(a)); // headers first, as names often sit there
    if (!files['word/document.xml']) throw new Error('This is not a Word document.');
    const lines = [];
    for (const name of names) {
      const xml = new DOMParser().parseFromString(files[name], 'application/xml');
      // Text boxes are stored twice; the fallback is the second copy
      for (const copy of [...xml.getElementsByTagName('mc:Fallback')]) copy.remove();
      for (const paragraph of xml.getElementsByTagName('w:p')) {
        let text = '';
        let size = 0;
        for (const node of paragraph.getElementsByTagName('*')) {
          let owner = node.parentNode;
          while (owner.nodeName !== 'w:p') owner = owner.parentNode;
          if (owner !== paragraph) continue; // belongs to a text box, which has its own turn
          if (node.nodeName === 'w:t') text += node.textContent;
          else if (node.nodeName === 'w:tab') text += '\t';
          else if (node.nodeName === 'w:br' || node.nodeName === 'w:cr') text += '\n';
          else if (node.nodeName === 'w:sz' && node.parentNode.parentNode.nodeName === 'w:r') size = Math.max(size, Number(node.getAttribute('w:val')) / 2 || 0);
        }
        for (const part of text.split('\n')) if (part.trim()) lines.push({ text: part, size, page: 1 });
      }
    }
    return lines;
  }

  function toLines(text) {
    return text.split(/\r\n|[\r\n\v\f]/).filter((line) => line.trim()).map((line) => ({ text: line, size: 0, page: 1 }));
  }

  // Word 97-2003: the text sits in the file as plain or two-byte runs, among formatting data
  function readDoc(bytes) {
    const usable = (text, pattern) => (text.match(pattern) || [])
      .flatMap((run) => run.split(/[\r\n\v\f\x07]+/))
      .map((line) => line.replace(/\x13[^\x14\x15]*\x14?|\x15/g, ''))
      .filter((line) => {
        const letters = (line.match(/[A-Za-z]/g) || []).length;
        return line.trim().length > 2 && (letters / line.length > 0.5 || /\d{4}/.test(line));
      });
    const single = usable(new TextDecoder('windows-1252').decode(bytes), /[\x09\x0a\x0b\x0c\x0d\x07\x13-\x15\x20-\x7e\u00a0-\u00ff\u2013-\u2022]{5,}/g);
    const double = usable(new TextDecoder('utf-16le').decode(bytes), /[\x09\x0a\x0b\x0c\x0d\x07\x13-\x15\x20-\x7e\u00a0-\u00ff\u2013-\u2022]{5,}/g);
    const best = single.join('').length > double.join('').length ? single : double;
    const stop = best.findIndex((line) => /^(?:Normal|Root Entry|Default Paragraph Font|Microsoft Office Word|Times New Roman|heading 1)$/i.test(line.trim()));
    return toLines((stop > 3 ? best.slice(0, stop) : best).join('\n'));
  }

  function readRtf(bytes) {
    const raw = new TextDecoder('windows-1252').decode(bytes);
    // Drop groups that hold fonts, styles, lists and pictures instead of text
    let body = '';
    for (let at = 0; at < raw.length; at++) {
      if (raw[at] === '{' && /^\{\s*\\(?:\*|fonttbl|colortbl|stylesheet|info|pict|listtable|listoverridetable)/.test(raw.slice(at, at + 30))) {
        for (let depth = 0; at < raw.length; at++) {
          if (raw[at] === '\\') at++;
          else if (raw[at] === '{') depth++;
          else if (raw[at] === '}' && --depth === 0) break;
        }
      } else body += raw[at];
    }
    const text = body
      .replace(/\\(?:par|line|row|page|sect)\b ?|\\\r?\n/g, '\n').replace(/\\(?:tab|cell)\b ?/g, '\t')
      .replace(/\\'([0-9a-f]{2})/gi, (_, hex) => new TextDecoder('windows-1252').decode(new Uint8Array([parseInt(hex, 16)])))
      .replace(/\\u(-?\d+) ?\??/g, (_, code) => String.fromCharCode((Number(code) + 65536) % 65536))
      .replace(/\\[a-z]+-?\d* ?|\\\*|[{}]/gi, '');
    return toLines(text);
  }

  const tidy = (line) => ({
    ...line,
    text: line.text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff\ue000-\uf8ff\x00-\x08\x0e-\x1f]/g, '').replace(/[ \t\u00a0]+/g, ' ').trim()
  });

  // The file's own first bytes decide its type, as names are often wrong
  async function readLines(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const start = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
    let lines = [];
    if (start.includes('%PDF-')) lines = await readPdf(bytes);
    else if (start.startsWith('PK')) lines = await readDocx(bytes);
    else if (start.startsWith('\xd0\xcf\x11\xe0')) lines = readDoc(bytes);
    else if (start.startsWith('{\\rtf')) lines = readRtf(bytes);
    else if (/\.txt$/i.test(file.name)) {
      const utf16 = start.startsWith('\xff\xfe');
      lines = toLines(new TextDecoder(utf16 ? 'utf-16le' : 'utf-8').decode(bytes));
    }
    return lines.map(tidy).filter((line) => line.text);
  }

  // ---- Details ----------------------------------------------------------------------------

  const digitsOf = (text) => String(text || '').replace(/\D/g, '');

  function findPhone(text) {
    let best = { score: 0, value: '' };
    for (const match of String(text).matchAll(/(?<![\d/])(?:\+|\(\+?|00)?\d[\d ().–-]{7,20}\d(?!\d)/g)) {
      const value = match[0].replace(/\s+/g, ' ').trim();
      const digits = digitsOf(value);
      if (/^\d{5}-\d{7}-\d$/.test(value)) continue;                          // CNIC
      if (/\b(?:19|20)\d{2}\s*[-–.]\s*(?:19|20)?\d{2}\b/.test(value) && !/^[+0(]/.test(value)) continue; // years
      const isPakMobile = /^(?:0092|92|0)?3\d{9}$/.test(digits) || /^(?:0092|92)03\d{9}$/.test(digits);
      const isInternational = /^\(?\+|^00/.test(value) && digits.length >= 10 && digits.length <= 15;
      const isLocal = /^\(?0/.test(value) && digits.length >= 10 && digits.length <= 12;
      const labelled = /(?:phone|mobile|cell|contact|tel|call|whatsapp|mob|ph)[^\n\d+(]{0,20}$/i.test(text.slice(Math.max(0, match.index - 32), match.index));
      const score = (isPakMobile ? 6 : isInternational ? 4 : isLocal ? 2 : 0) + (labelled && digits.length >= 9 && digits.length <= 15 ? 3 : 0);
      if (score > best.score) best = { score, value };
    }
    return best.value;
  }

  const findEmail = (text) => (String(text).match(/[A-Z0-9][A-Z0-9._%+-]*@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i) || [''])[0];

  const DEGREES = [
    ['PhD', /\bPh\.?\s?D\b/], ['M.Phil', /\bM\.?\s?Phil\b/i],
    ['FCA', /\bFCA\b/], ['ACA', /\bACA\b/], ['CA', /\bCA\b(?=[\s,(-]*(?:ICAP|Finalist|Inter|Final|Qualified|\())|\bChartered Accountant\b/i],
    ['FCCA', /\bFCCA\b/], ['ACCA', /\bACCA\b/], ['FCMA', /\bFCMA\b/], ['ACMA', /\bACMA\b/], ['CMA', /\bCMA\b/], ['CPA', /\bCPA\b/],
    ['CFA', /\bCFA\b/], ['CIA', /\bCIA\b/], ['CISA', /\bCISA\b/], ['EMBA', /\bEMBA\b/], ['MBA', /\bM\.?B\.?A\b/], ['LLB', /\bLL\.?B\b/],
    ['M.Com', /\bM\.?\s?Com\b/i], ['MSc', /\bM\.?Sc\b/], ['MS', /\bMS\b(?!\s*(?:office|excel|word|power|outlook|access|project|windows|visio|dynamics|sql|teams|-))/i, /\bMS\b/],
    ['BBA', /\bBBA\b/], ['B.Com', /\bB\.?\s?Com\b/i], ['BSc', /\bB\.?Sc\b/], ['BS', /\bBS\b(?=[\s,(:-])/], ['B.E', /\bB\.E\b/], ['B.Tech', /\bB\.?Tech\b/i],
    ["Master's", /\bMaster(?:['’]?s)?\b(?=\s+(?:degree|of|in)\b)/i], ["Bachelor's", /\bBachelor(?:['’]?s)?\b(?=\s+(?:degree|of|in)\b)/i],
    ['Intermediate', /\b(?:F\.?Sc|I\.?Com|A[- ]Levels?)\b/]
  ];

  function findEducation(text) {
    const found = DEGREES.filter(([, pattern, exact]) => pattern.test(text) && (!exact || exact.test(text))).map(([label]) => label);
    // A fellow is also an associate, and named degrees make the general word redundant
    const skip = { ACA: 'FCA', CA: 'FCA', ACCA: 'FCCA', ACMA: 'FCMA', CMA: 'FCMA' };
    const kept = found.filter((label) => !found.includes(skip[label]) && !(label === 'CA' && found.includes('ACA')));
    const specific = kept.filter((label) => !/'s$|Intermediate/.test(label));
    return (specific.length ? specific : kept).slice(0, 5).join(', ');
  }

  function findAge(text) {
    const age = text.match(/\bage\s*[:\-–]?\s*(\d{2})\b(?!\s*[-–/]\s*\d)/i);
    if (age && age[1] >= 16 && age[1] <= 80) return age[1];
    const born = text.match(/(?:date\s+of\s+birth|\bd\.?\s?o\.?\s?b\.?|\bborn)[^\n]{0,25}?\b(19[4-9]\d|20[01]\d)\b/i);
    if (!born) return '';
    const years = new Date().getFullYear() - Number(born[1]);
    return years >= 16 && years <= 80 ? String(years) : '';
  }

  function findExperience(text) {
    const match = text.match(/\b(\d{1,2}(?:\.\d)?\s*\+?)\s*(?:years?|yrs?)['’]?(?:\s+(?:of|in))?(?:\s+[\p{L}&,/-]+){0,6}?\s+(?:experience|exp)\b/iu)
      || text.match(/\bexperience\s*[:\-–]?\s*(?:of\s+)?(?:over\s+|more\s+than\s+)?(\d{1,2}(?:\.\d)?\s*\+?)\s*(?:years?|yrs?)\b/i);
    return match && parseFloat(match[1]) > 0 && parseFloat(match[1]) <= 55 ? `${match[1].replace(/\s/g, '')} years` : '';
  }

  const ROLE = /\b(?:chief|officer|c[efot]o|manager|director|head|president|controller|accountant|auditor|engineer|developer|analyst|consultant|executive|supervisor|coordinator|specialist|administrator|assistant|advisor|partner|lead|designer|architect|officer|lecturer|teacher|technician|trainee|intern|associate)\b/i;
  const ORG = /\b(?:limited|ltd|pvt|llc|llp|inc|corp|corporation|company|bank|industries|holdings|group|enterprises|mills|associates|university|hospital|foundation|authority|services|solutions|technologies|motors|foods|textiles?|energy|pharma\w*|cement|insurance|international)\b/i;
  const DATES = /[([]?\s*(?:(?:from|since)\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.,'’-]*)?(?:(?:19|20)\d{2}|\d{1,2}\/\d{2,4})\s*(?:(?:[-–—]|to|till|until)\s*(?:(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.,'’-]*)?(?:(?:19|20)\d{2}|\d{1,2}\/\d{2,4})|present|current|date|now|todate|to date))?\s*[)\]]?/gi;

  function findLastJob(lines, text) {
    const label = (pattern) => (text.match(pattern) || ['', ''])[1].trim().slice(0, 80);
    let role = label(/^\s*(?:last|current|present)?\s*(?:designation|job title|current role|position)\s*[:–]\s*([^\n|]{2,80})/im);
    let org = label(/^\s*(?:last|current|present)?\s*(?:organi[sz]ation|employer|company)\s*[:–]\s*([^\n|]{2,80})/im);
    const heading = lines.findIndex((line) => line.text.length < 45
      && /^(?:\W*(?:professional|work|working|employment|career|job|relevant|corporate|key)?\s*(?:experiences?|history|record)(?:\s+(?:summary|history|details|profile))?|\W*(?:employment|career)\s+(?:history|record|summary))\W*$/i.test(line.text));
    if (heading >= 0 && (!role || !org)) {
      for (const line of lines.slice(heading + 1, heading + 8)) {
        if (line.text.length > 130 || /^[•▪●*➢-]/.test(line.text)) continue;
        const parts = line.text.replace(DATES, ' | ').split(/\s*[|•\t]\s*|\s+[-–—]\s+|\s+at\s+|,\s+|\s+@\s+/)
          .map((part) => part.replace(/^[\s:,.–-]+|[\s:,–-]+$/g, '')).filter((part) => /\p{L}{2}/u.test(part) && part.length <= 80);
        if (parts.some((part) => /[.;]$/.test(part) && part.split(' ').length > 6)) continue; // a sentence
        for (const part of parts) {
          if (!role && ROLE.test(part) && part.split(' ').length <= 9) role = part;
          else if (!org && ORG.test(part) && part.split(' ').length <= 10) org = part;
        }
        // "Chief Financial Officer | Interloop": the other half of a role line is the employer
        if (!org && role && parts[parts.indexOf(role) + 1] && !NOT_NAME.has(parts[parts.indexOf(role) + 1].toLowerCase())) org = parts[parts.indexOf(role) + 1];
        if (role && org) break;
      }
    }
    return { role, org };
  }

  function findName(lines, { filename, email, positionTitles }) {
    const stops = stopsFor(positionTitles);
    const fromFile = nameFromFilename(filename, positionTitles);
    const fileWords = fromFile.toLowerCase().split(' ').filter((word) => word.length > 2);
    const mailbox = email.split('@')[0].toLowerCase().replace(/[^a-z]/g, '');
    const firstPage = lines.filter((line) => line.page === 1);
    const sizes = firstPage.flatMap((line) => (line.size ? Array(Math.ceil(line.text.length / 20)).fill(line.size) : [])).sort((a, b) => a - b);
    const normal = sizes[Math.floor(sizes.length / 2)] || 0;

    const candidates = [];
    firstPage.forEach((line, index) => {
      const ratio = normal && line.size ? line.size / normal : 1;
      if (index > 25 && ratio < 1.35) return;
      const label = line.text.match(/^(?:(?:full|candidate|applicant)\s+)?name\s*[:–-]\s*(.+)$/i);
      let text = label ? label[1] : line.text;
      // "A L I   R A Z A"
      if (/^(?:\p{L} ){3,}\p{L}$/u.test(text) && fromFile && text.replace(/ /g, '').toLowerCase() === fromFile.replace(/ /g, '').toLowerCase()) text = fromFile;
      if (text.length > 90 || NOT_NAME_LINE.test(text) || /@|https?:|www\./i.test(text)) return;
      const next = firstPage[index + 1];
      const alone = (value) => /^\p{L}[\p{L}.'’-]+$/u.test(value);
      // A first and last name on separate large lines
      if (alone(text) && next && alone(next.text) && ratio >= 1.35 && Math.abs(next.size - line.size) < 1) text += ` ${next.text}`;
      for (const run of nameRuns(text, stops)) {
        const lower = run.map((word) => word.toLowerCase());
        const inFile = lower.filter((word) => fileWords.includes(word)).length;
        const inMail = mailbox ? lower.filter((word) => word.length > 2 && mailbox.includes(word)).length : 0;
        if (!label && run.length < 2 && !(inFile && ratio >= 1.35)) continue;
        if (!run.every((word) => /^\p{Lu}/u.test(word) || /^(?:bin|ibn|ul|ur|al|el|de|van|von|e)$/i.test(word))) continue;
        const only = run.join(' ').length / text.replace(/[^\p{L} ]/gu, '').trim().length;
        candidates.push({
          run,
          score: (label ? 20 : 0) + inFile * 8 + inMail * 5 + Math.max(0, 6 - index) + Math.min(8, Math.max(0, (ratio - 1) * 10)) + (only > 0.9 ? 3 : 0)
        });
      }
    });
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best || best.score < (fileWords.length > 1 ? 9 : 7)) return fromFile;
    const bestName = best.run.join(' ');
    const related = best.run.some((word) => fileWords.includes(word.toLowerCase()) || (word.length > 3 && mailbox.includes(word.toLowerCase())));
    // A clear name in the file name beats an unrelated, weak guess from the text
    if (fileWords.length > 1 && !related && best.score < 14) return fromFile;
    return bestName;
  }

  function findDetails(lines, { filename = '', positionTitles = [] } = {}) {
    const text = lines.map((line) => line.text).join('\n');
    const email = findEmail(text);
    const { role, org } = findLastJob(lines, text);
    const notice = text.match(/\bnotice(?:\s+period)?\s*[:\-–]\s*([^\n|]{2,40})/i) || text.match(/\b(\d{1,3}\s*(?:days?|weeks?|months?))['’]?\s+notice\b/i)
      || text.match(/\b(immediate(?:ly)?\s+(?:joining|joiner|available))\b/i);
    return {
      name: findName(lines, { filename, email, positionTitles }),
      contact: findPhone(text),
      email,
      age: findAge(text),
      totalExperience: findExperience(text),
      education: findEducation(text),
      lastOrganization: org,
      lastDesignation: role,
      noticePeriod: notice ? notice[1].trim() : ''
    };
  }

  // Never throws: a CV that cannot be read can still be stored, with its problem explained
  async function read(file, options = {}) {
    let lines = [];
    let problem = '';
    if (/\.(?:png|jpe?g|gif|webp)$/i.test(file.name)) problem = 'This is a picture, so its text cannot be read.';
    else {
      try {
        lines = await readLines(file);
        if (lines.map((line) => line.text).join('').length < 10) problem = 'No text found. It may be a scan.';
      } catch (error) {
        console.warn(`Could not read ${file.name}:`, error);
        problem = error?.name === 'PasswordException' ? 'This PDF is password-protected.' : 'The text of this file could not be read.';
      }
    }
    return {
      text: lines.map((line) => line.text).join('\n'),
      details: findDetails(lines, { ...options, filename: file.name }),
      problem
    };
  }

  // The last ten digits, so +92 300 1234567 and 0300-1234567 are the same person
  const phoneKey = (phone) => (digitsOf(phone).length >= 9 ? digitsOf(phone).slice(-10) : '');

  return {
    read,
    nameFromFilename,
    findDetails: (text, options) => findDetails(toLines(String(text)).map(tidy), options),
    findPhone,
    findEducation,
    phoneKey
  };
})();
