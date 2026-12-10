import * as pdfjsLib from "./assets/vendor/pdf.mjs";

const DEFAULT_ACCENT = "#242379";

const editor = document.querySelector("#editor");
const TEMPLATE_NAMES = {
  ats: "ATS Friendly",
  modern: "Modern",
  executive: "Executive",
  creative: "Creative"
};
const IMPORTED_SECTION_TITLES = {
  experience: "Experience",
  projects: "Projects",
  education: "Education",
  certifications: "Certifications & Training",
  languages: "Languages",
  references: "References"
};
const papers = Object.fromEntries(
  Object.keys(TEMPLATE_NAMES).map((template) => [template, document.querySelector(`#paper-${template}`)])
);
const accentInput = document.querySelector("#accent");
const accentControl = document.querySelector(".accent-control");
const photoInput = document.querySelector("#profile-photo");
const photoStatus = document.querySelector("#photo-status");
const removePhotoButton = document.querySelector("#remove-photo");
const resumeUpload = document.querySelector("#resume-upload");
const resumeImportStatus = document.querySelector("#resume-import-status");
const importedSectionsList = document.querySelector("#imported-sections-list");
const templateModal = document.querySelector("#template-modal");
const templateModalTitle = document.querySelector("#template-modal-title");
const templateModalPaper = document.querySelector("#template-modal-paper");
const templateModalStatus = document.querySelector("#template-modal-status");
const downloadStatus = document.querySelector("#download-status");
const documentTypeInputs = Array.from(document.querySelectorAll("input[name='document-type']"));
const resumeModeControl = document.querySelector("#resume-mode-control");
const resumeModeInput = document.querySelector("#resume-mode");
const documentFormatStatus = document.querySelector("#document-format-status");
const pageLengthStatus = document.querySelector("#page-length-status");
const printButton = document.querySelector("#print");
const modalPrintButton = document.querySelector("#modal-print");
const pageEstimator = document.createElement("div");
pageEstimator.className = "page-estimator";
pageEstimator.setAttribute("aria-hidden", "true");
document.body.append(pageEstimator);
let photoImportVersion = 0;
let resumeImportVersion = 0;
let legacyStorageClearFailed = false;

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("assets/vendor/pdf.worker.mjs", document.baseURI).toString();

clearLegacySavedData();
let state = normalizeState(null);
state = normalizeState(exampleState("modern"));
if (!TEMPLATE_NAMES[state.template]) state.template = "ats";

function hasResumeData(candidate) {
  const profileHasContent = Object.values(candidate.profile)
    .some((value) => String(value ?? "").trim());
  const entriesHaveContent = ["experience", "projects", "education", "certifications", "references", "languages"]
    .some((sectionName) => candidate[sectionName].some((entry) => (
      entry && typeof entry === "object" &&
      Object.entries(entry).some(([key, value]) => key !== "id" && String(value ?? "").trim())
    )));
  const importedContent = Array.isArray(candidate.importedSections) &&
    candidate.importedSections.some((section) => section && String(section.content ?? "").trim());
  return profileHasContent || String(candidate.skills ?? "").trim() !== "" || entriesHaveContent || importedContent;
}

function blankState() {
  return {
    template: "ats",
    accent: DEFAULT_ACCENT,
    documentType: "resume",
    resumeMode: "targeted",
    showDemoPortrait: false,
    profile: {
      fullName: "",
      headline: "",
      email: "",
      phone: "",
      location: "",
      website: "",
      photoDataUrl: "",
      summary: ""
    },
    experience: [],
    projects: [],
    education: [],
    certifications: [],
    references: [],
    languages: [],
    importedSections: [],
    skills: ""
  };
}

function normalizeState(saved) {
  const defaults = blankState();
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return defaults;
  const importedSections = Array.isArray(saved.importedSections)
    ? saved.importedSections
      .filter((section) => section && typeof section === "object" && !Array.isArray(section))
      .map((section) => ({
        id: typeof section.id === "string" && section.id ? section.id : uid(),
        key: ["experience", "projects", "education", "certifications", "languages", "references", "other"].includes(section.key) ? section.key : "other",
        title: typeof section.title === "string" ? section.title : "Additional Information",
        content: typeof section.content === "string" ? section.content : ""
      }))
      .filter((section) => section.content.trim())
    : [];
  const profile = {
    ...defaults.profile,
    ...(saved.profile && typeof saved.profile === "object" && !Array.isArray(saved.profile) ? saved.profile : {})
  };
  const addressSection = importedSections.find((section) => (
    section.key === "other" && /^(?:additional information|imported cv details)$/i.test(section.title.trim())
  ));
  if (addressSection) {
    const lines = addressSection.content.split("\n");
    const addressIndex = lines.findIndex((line) => /^\s*(?:address|location)\s*:/i.test(line));
    if (addressIndex >= 0) {
      const address = lines[addressIndex].replace(/^\s*(?:address|location)\s*:\s*/i, "").trim();
      if (address) {
        const existingLocation = String(profile.location ?? "").trim();
        if (!existingLocation) profile.location = address;
        else if (!existingLocation.toLowerCase().includes(address.toLowerCase())) {
          profile.location = `${existingLocation}, ${address}`;
        }
        lines.splice(addressIndex, 1);
        addressSection.content = lines.join("\n").trim();
        if (!addressSection.content) importedSections.splice(importedSections.indexOf(addressSection), 1);
      }
    }
  }
  const additionalInfoIndex = importedSections.findIndex((section) => (
    section.key === "other" && /^additional information$/i.test(section.title.trim())
  ));
  if (additionalInfoIndex >= 0 && String(profile.location ?? "").trim()) {
    importedSections.splice(additionalInfoIndex, 1);
  }
  let skills = typeof saved.skills === "string" ? saved.skills : defaults.skills;
  const educationSection = importedSections.find((section) => section.key === "education");
  if (educationSection && !skills.trim()) {
    const lines = educationSection.content.split("\n");
    const skillsHeadingIndex = lines.findIndex((line) => classifyResumeHeading(line)?.key === "skills");
    if (skillsHeadingIndex >= 0) {
      skills = lines.slice(skillsHeadingIndex + 1).join(" ").replace(/\s+/g, " ").trim();
      educationSection.content = lines.slice(0, skillsHeadingIndex).join("\n").trim();
      if (!educationSection.content) importedSections.splice(importedSections.indexOf(educationSection), 1);
    }
  }
  const experienceSection = importedSections.find((section) => section.key === "experience");
  if (experienceSection) {
    const lines = experienceSection.content.split("\n");
    const projectsHeadingIndex = lines.findIndex((line) => classifyResumeHeading(line)?.key === "projects");
    if (projectsHeadingIndex >= 0) {
      const projectsContent = lines.slice(projectsHeadingIndex + 1).join("\n").trim();
      experienceSection.content = lines.slice(0, projectsHeadingIndex).join("\n").trim();
      if (projectsContent) {
        importedSections.push({
          id: uid(),
          key: "projects",
          title: IMPORTED_SECTION_TITLES.projects,
          content: projectsContent
        });
      }
      if (!experienceSection.content) importedSections.splice(importedSections.indexOf(experienceSection), 1);
    }
  }
  if (/^(?:phone|mobile|tel|email|address)\s*:/i.test(String(profile.headline ?? "").trim())) {
    profile.headline = "";
  }
  return {
    ...defaults,
    ...saved,
    showDemoPortrait: saved.showDemoPortrait === true,
    importedSections,
    skills,
    profile,
    experience: Array.isArray(saved.experience) ? saved.experience : [],
    projects: Array.isArray(saved.projects) ? saved.projects : [],
    education: Array.isArray(saved.education) ? saved.education : [],
    certifications: Array.isArray(saved.certifications) ? saved.certifications : [],
    references: Array.isArray(saved.references) ? saved.references : [],
    languages: Array.isArray(saved.languages) ? saved.languages : []
  };
}

function exampleState(template = state.template || "ats") {
  return {
    template,
    accent: state.accent || DEFAULT_ACCENT,
    documentType: state.documentType || "resume",
    resumeMode: state.resumeMode || "targeted",
    showDemoPortrait: true,
    profile: {
      fullName: "Miriam Kila",
      headline: "Information Technology Graduate",
      email: "miriam.kila@example.com",
      phone: "",
      location: "Port Moresby, Papua New Guinea",
      website: "",
      summary: "Information Technology graduate with practical experience supporting digital services and helping people solve everyday technology problems. Seeking an opportunity to contribute, learn, and grow."
    },
    experience: [
      {
        id: uid(),
        role: "ICT Support Volunteer",
        company: "Community Learning Centre",
        location: "Port Moresby",
        start: "Sep 2025",
        end: "Present",
        bullets: "Helped learners use computers and online learning tools\nPrepared simple setup guides and resolved common technical issues"
      }
    ],
    projects: [],
    education: [
      {
        id: uid(),
        school: "IBSUniversity",
        credential: "Bachelor of Information Technology",
        start: "2022",
        end: "2025",
        detail: "Relevant coursework: information systems, networking, and web development"
      }
    ],
    certifications: [],
    references: [
      {
        id: uid(),
        name: "Ms. Helen Tovia",
        relationship: "Lecturer",
        organization: "IBSUniversity",
        email: "helen.tovia@example.com",
        phone: ""
      }
    ],
    languages: [],
    importedSections: [],
    skills: "IT support, Microsoft 365, networking basics, communication, teamwork"
  };
}

function normalizeImportedText(text) {
  return String(text ?? "")
    .replaceAll("\u0000", "")
    .replace(/\r\n?/g, "\n")
    .replaceAll("\u00a0", " ")
    .replace(/[•●▪◦]/g, "\n• ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extractPdfText(file) {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages > 40) {
      throw new Error("This PDF has more than 40 pages. Please upload a shorter CV.");
    }

    const pages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = content.items
        .filter((item) => typeof item.str === "string" && item.str.trim())
        .map((item) => ({
          text: item.str.trim(),
          x: item.transform ? item.transform[4] : 0,
          y: item.transform ? item.transform[5] : 0
        }))
        .sort((left, right) => right.y - left.y || left.x - right.x);
      const rows = [];
      for (const item of items) {
        let row = rows.find((candidate) => Math.abs(candidate.y - item.y) < 2);
        if (!row) {
          row = { y: item.y, items: [] };
          rows.push(row);
        }
        row.items.push(item);
      }
      pages.push(rows
        .sort((left, right) => right.y - left.y)
        .map((row) => row.items.sort((left, right) => left.x - right.x).map((item) => item.text).join(" "))
        .join("\n"));
    }
    return normalizeImportedText(pages.join("\n\n"));
  } finally {
    await loadingTask.destroy();
  }
}

function validateDocxArchive(buffer) {
  const view = new DataView(buffer);
  const minimumOffset = Math.max(0, buffer.byteLength - 65557);
  let endRecord = -1;
  for (let offset = buffer.byteLength - 22; offset >= minimumOffset; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endRecord = offset;
      break;
    }
  }
  if (endRecord < 0) throw new Error("This Word file is damaged or is not a valid DOCX document.");

  const entryCount = view.getUint16(endRecord + 10, true);
  const centralSize = view.getUint32(endRecord + 12, true);
  let offset = view.getUint32(endRecord + 16, true);
  if (entryCount === 0xffff || centralSize === 0xffffffff || offset === 0xffffffff) {
    throw new Error("ZIP64 Word documents are not supported. Save the CV as a standard DOCX file and try again.");
  }
  if (entryCount > 2000 || offset + centralSize > endRecord) {
    throw new Error("This Word file has an invalid or unusually large document structure.");
  }

  let uncompressedSize = 0;
  for (let entryIndex = 0; entryIndex < entryCount; entryIndex += 1) {
    if (offset + 46 > buffer.byteLength || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("This Word file is damaged or is not a valid DOCX document.");
    }
    const compressedSize = view.getUint32(offset + 20, true);
    const fileSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    if (compressedSize === 0xffffffff || fileSize === 0xffffffff) {
      throw new Error("ZIP64 Word documents are not supported. Save the CV as a standard DOCX file and try again.");
    }
    uncompressedSize += fileSize;
    if (uncompressedSize > 80 * 1024 * 1024) {
      throw new Error("This Word file expands beyond the 80 MB import limit.");
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
}

async function extractDocxText(file) {
  if (!window.mammoth) throw new Error("The Word reader could not be loaded. Reload the page and try again.");
  const arrayBuffer = await file.arrayBuffer();
  validateDocxArchive(arrayBuffer);
  const result = await window.mammoth.extractRawText({ arrayBuffer });
  return normalizeImportedText(result.value);
}

function classifyResumeHeading(line) {
  const heading = line
    .trim()
    .replace(/^#+\s*/, "")
    .replace(/[:\s]+$/, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const aliases = {
    summary: ["summary", "professional summary", "profile", "professional profile", "career objective", "objective", "personal statement"],
    experience: ["experience", "work experience", "professional experience", "employment", "employment history", "work history", "career history", "volunteer experience"],
    projects: ["projects", "selected projects", "personal projects", "academic projects", "key projects", "leadership and key projects"],
    education: ["education", "education and qualifications", "academic background", "academic history", "academic qualifications", "qualifications"],
    skills: ["skills", "key skills", "technical skills", "technical and soft skills", "core skills", "core competencies", "competencies"],
    certifications: ["certifications", "certificates", "licenses", "licences", "certifications and training", "certifications and licenses", "licenses and certifications"],
    languages: ["languages", "language skills"],
    references: ["references", "referees"]
  };
  for (const [key, names] of Object.entries(aliases)) {
    if (names.includes(heading)) return { key, title: IMPORTED_SECTION_TITLES[key] || heading };
  }
  if (line.trim().endsWith(":") && line.trim().length <= 48 && !/@|https?:\/\//i.test(line)) {
    return { key: "other", title: line.trim().replace(/:\s*$/, "") };
  }
  return null;
}

function parseImportedResume(text) {
  const normalizedText = normalizeImportedText(text);
  if (normalizedText.length < 20) {
    throw new Error("No readable text was found. Scanned or image-only PDFs need OCR before import.");
  }

  const headerLines = [];
  const sections = [];
  let currentSection = null;
  for (const line of normalizedText.split("\n")) {
    const heading = classifyResumeHeading(line);
    if (heading) {
      currentSection = sections.find((section) => section.key === heading.key && section.title === heading.title);
      if (!currentSection) {
        currentSection = { ...heading, lines: [] };
        sections.push(currentSection);
      } else {
        currentSection.lines.push("");
      }
    } else if (currentSection) {
      currentSection.lines.push(line);
    } else {
      headerLines.push(line);
    }
  }

  const headerText = headerLines.join("\n");
  const email = headerText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const website = headerText.match(/(?:https?:\/\/|www\.)[^\s|,;]+|(?:linkedin\.com|github\.com)\/[^\s|,;]+/i);
  const phoneCandidates = headerText.match(/(?:\+\s?\d[\d\s().-]{5,}\d|\b\d[\d\s().-]{6,}\d)/g) || [];
  const phone = phoneCandidates.find((candidate) => {
    const digits = candidate.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15;
  });
  const headerParts = headerLines
    .flatMap((line) => line.split(/[|•]/))
    .map((part) => part.trim())
    .filter((part) => part && !/@|https?:\/\/|www\.|linkedin\.com|github\.com/i.test(part) && !/\d{7,}/.test(part));
  const address = headerParts.find((part) => /^(?:address|location)\s*:/i.test(part))
    ?.replace(/^(?:address|location)\s*:\s*/i, "")
    .trim() || "";
  const ignoredHeader = new Set(["resume", "curriculum vitae", "curriculum vitae of", "cv"]);
  const candidates = headerParts.filter((part) => !ignoredHeader.has(part.toLowerCase()) && !/^(?:address|location)\s*:/i.test(part));
  const name = candidates.find((part) => part.length <= 60 && part.split(/\s+/).length <= 6) || "";
  const headline = candidates.find((part) => (
    part !== name &&
    part.length <= 100 &&
    !/^(?:phone|mobile|tel|email|address)\s*:/i.test(part) &&
    part !== phone
  )) || "";
  const summary = sections.filter((section) => section.key === "summary")
    .map((section) => section.lines.join("\n").trim())
    .filter(Boolean)
    .join("\n\n");
  const skills = sections.filter((section) => section.key === "skills")
    .flatMap((section) => section.lines)
    .map((line) => line.replace(/^(?:[-*•▪◦]|\d+[.)])\s+/, "").trim())
    .filter(Boolean)
    .join(", ");
  const importedSections = sections
    .filter((section) => section.key !== "summary" && section.key !== "skills")
    .map((section) => ({
      id: uid(),
      key: Object.prototype.hasOwnProperty.call(IMPORTED_SECTION_TITLES, section.key) ? section.key : "other",
      title: section.title,
      content: section.lines.join("\n").trim()
    }))
    .filter((section) => section.content);

  if (!sections.length) {
    const remaining = normalizedText.split("\n")
      .filter((line) => line.trim() && line.trim() !== name && line.trim() !== headline)
      .filter((line) => !/@|https?:\/\/|www\.|linkedin\.com|github\.com/i.test(line));
    if (remaining.length) {
      importedSections.push({
        id: uid(),
        key: "other",
        title: "Imported CV details",
        content: remaining.join("\n")
      });
    }
  } else {
    const unclassifiedHeader = candidates.filter((part) => part !== name && part !== headline);
    if (unclassifiedHeader.length) {
      importedSections.unshift({
        id: uid(),
        key: "other",
        title: "Additional Information",
        content: unclassifiedHeader.join("\n")
      });
    }
  }

  return {
    profile: {
      fullName: name,
      headline,
      email: email ? email[0] : "",
      phone: phone || "",
      location: address,
      website: website ? website[0].replace(/[),.;]+$/, "") : "",
      photoDataUrl: "",
      summary
    },
    skills,
    importedSections
  };
}

function uid() {
  return Math.random().toString(36).slice(2, 9);
}

function clearLegacySavedData() {
  for (const storageName of ["localStorage", "sessionStorage"]) {
    try {
      const storage = window[storageName];
      storage.removeItem("resume-studio-v1");
      storage.removeItem("resume-studio-cleared-v1");
    } catch (error) {
      legacyStorageClearFailed = true;
      console.error("Could not remove a previous saved CV from browser storage.", { storageName, error });
      downloadStatus.textContent = "This browser could not remove a draft saved by an earlier version. Clear this site's browser data before continuing.";
    }
  }
}

function cancelPendingResumeImport() {
  resumeImportVersion += 1;
  resumeUpload.disabled = false;
  resumeUpload.value = "";
  printButton.disabled = false;
  modalPrintButton.disabled = false;
}

function clearResumeDraft(status) {
  cancelPendingResumeImport();
  photoImportVersion += 1;
  photoInput.value = "";
  photoInput.disabled = false;
  state.documentType = "resume";
  state.resumeMode = "targeted";
  syncDocumentFormatControls();
  document.querySelector("#job-description").value = "";
  state = blankState();
  resumeImportStatus.textContent = "Import a PDF or DOCX to begin. Extracted text stays in memory only.";
  resumeImportStatus.className = "import-status";
  fillProfile();
  renderLists();
  renderPreview();
  updateKeywordSuggestions();
  syncDocumentFormatControls();
  templateModal.close();
  templateModalPaper.replaceChildren();
  downloadStatus.textContent = legacyStorageClearFailed
    ? `${status} An older saved draft could not be removed; clear this site's browser data before ending the session.`
    : status;
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function lines(value) {
  return String(value ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function skillList(value) {
  return String(value ?? "")
    .split(",")
    .map((skill) => skill.trim())
    .filter(Boolean);
}

function conciseText(value, wordLimit) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const words = text.split(" ");
  if (words.length <= wordLimit) return text;
  return `${words.slice(0, wordLimit).join(" ").replace(/[,:;]+$/, "")}...`;
}

function contactLine(profile) {
  return [profile.email, profile.phone, profile.location, profile.website]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" | ");
}

function renderLists() {
  document.querySelector("#experience-list").innerHTML = state.experience.map((job) => `
    <article class="entry" data-kind="experience" data-id="${job.id}">
      <div class="grid">
        <label>Role <input name="role" value="${esc(job.role)}"></label>
        <label>Organization <input name="company" value="${esc(job.company)}"></label>
        <label>Start <input name="start" value="${esc(job.start)}" placeholder="Sep 2025"></label>
        <label>End <input name="end" value="${esc(job.end)}" placeholder="Present"></label>
      </div>
      <label class="stack">Location <input name="location" value="${esc(job.location)}"></label>
      <label class="stack">Highlights, one per line
        <textarea name="bullets" rows="4" placeholder="Action + task + result; include specific evidence where accurate.">${esc(job.bullets)}</textarea>
      </label>
      <button type="button" class="text-btn remove" data-remove="experience">Remove</button>
    </article>
  `).join("");

  document.querySelector("#project-list").innerHTML = state.projects.map((project) => `
    <article class="entry" data-kind="projects" data-id="${project.id}">
      <div class="grid">
        <label>Project name <input name="name" value="${esc(project.name)}"></label>
        <label>Date or period <input name="date" value="${esc(project.date)}" placeholder="2025"></label>
      </div>
      <label class="stack">Link (optional) <input name="link" value="${esc(project.link)}" placeholder="github.com/your-project"></label>
      <label class="stack">What did you build or contribute?
        <textarea name="details" rows="3" placeholder="Your contribution, relevant tools, and result.">${esc(project.details)}</textarea>
      </label>
      <button type="button" class="text-btn remove" data-remove="projects">Remove</button>
    </article>
  `).join("");

  document.querySelector("#education-list").innerHTML = state.education.map((school) => `
    <article class="entry" data-kind="education" data-id="${school.id}">
      <div class="grid">
        <label>School <input name="school" value="${esc(school.school)}"></label>
        <label>Credential <input name="credential" value="${esc(school.credential)}" placeholder="B.S. Computer Science"></label>
        <label>Start <input name="start" value="${esc(school.start)}"></label>
        <label>End <input name="end" value="${esc(school.end)}"></label>
      </div>
      <label class="stack">Detail <input name="detail" value="${esc(school.detail)}" placeholder="Coursework, honors, or GPA"></label>
      <button type="button" class="text-btn remove" data-remove="education">Remove</button>
    </article>
  `).join("");

  document.querySelector("#certification-list").innerHTML = state.certifications.map((certification) => `
    <article class="entry" data-kind="certifications" data-id="${certification.id}">
      <div class="grid">
        <label>Certification or training <input name="title" value="${esc(certification.title)}"></label>
        <label>Issuing organization <input name="issuer" value="${esc(certification.issuer)}"></label>
        <label>Date earned <input name="date" value="${esc(certification.date)}" placeholder="2025"></label>
      </div>
      <button type="button" class="text-btn remove" data-remove="certifications">Remove</button>
    </article>
  `).join("");

  document.querySelector("#reference-list").innerHTML = state.references.map((reference) => `
    <article class="entry" data-kind="references" data-id="${reference.id}">
      <div class="grid">
        <label>Reference name <input name="name" value="${esc(reference.name)}"></label>
        <label>Relationship <input name="relationship" value="${esc(reference.relationship)}" placeholder="Manager, lecturer, supervisor"></label>
        <label>Organization <input name="organization" value="${esc(reference.organization)}"></label>
        <label>Email <input name="email" value="${esc(reference.email)}" type="email"></label>
        <label>Phone <input name="phone" value="${esc(reference.phone)}" autocomplete="tel"></label>
      </div>
      <button type="button" class="text-btn remove" data-remove="references">Remove</button>
    </article>
  `).join("");

  document.querySelector("#language-list").innerHTML = state.languages.map((language) => `
    <article class="entry" data-kind="languages" data-id="${language.id}">
      <div class="grid">
        <label>Language <input name="name" value="${esc(language.name)}"></label>
        <label>Proficiency <input name="proficiency" value="${esc(language.proficiency)}" placeholder="Fluent, conversational, basic"></label>
      </div>
      <button type="button" class="text-btn remove" data-remove="languages">Remove</button>
    </article>
  `).join("");

  importedSectionsList.hidden = state.importedSections.length === 0;
  importedSectionsList.innerHTML = state.importedSections.map((importedSection) => `
    <article class="imported-section-entry entry" data-kind="importedSections" data-id="${esc(importedSection.id)}">
      <label>Imported section heading <input name="title" value="${esc(importedSection.title)}"></label>
      <label class="stack">Extracted text
        <textarea name="content" rows="5">${esc(importedSection.content)}</textarea>
      </label>
      <button type="button" class="text-btn remove" data-remove="importedSections">Remove section</button>
    </article>
  `).join("");
}

function fillProfile() {
  for (const input of editor.querySelectorAll("[data-profile]")) {
    input.value = state.profile[input.name] ?? "";
  }
  const hasPhoto = Boolean(state.profile.photoDataUrl);
  photoStatus.textContent = hasPhoto
    ? "Photo ready in this tab's memory. It is not uploaded or saved. Photo expectations vary by country and employer; ATS Friendly stays photo-free."
    : state.showDemoPortrait
      ? "The Modern example uses initials as a portrait placeholder. Add your own photo to personalize it; ATS Friendly stays photo-free."
      : "A clear, professional headshot works best. Photo expectations vary by country and employer. Photos are resized in this tab's memory, not uploaded or saved; ATS Friendly stays photo-free.";
  removePhotoButton.disabled = !hasPhoto;
  document.querySelector("#skills").value = state.skills;
  accentInput.value = state.accent;
  for (const option of document.querySelectorAll(".preview-option")) {
    const selected = option.dataset.option === state.template;
    option.classList.toggle("is-selected", selected);
    const button = option.querySelector(".select-template");
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
    button.textContent = selected ? "Selected" : "Select";
  }
  accentControl.classList.toggle("is-disabled", state.template === "ats");
  accentInput.disabled = state.template === "ats";
  document.querySelector("#selection-label").textContent = `${TEMPLATE_NAMES[state.template]} selected`;
  document.documentElement.style.setProperty("--accent", state.accent);
}

function section(title, body) {
  if (!body) return "";
  return `<section class="section"><h3>${title}</h3>${body}</section>`;
}

function importedContentHtml(content) {
  return String(content ?? "")
    .split(/\n\s*\n/)
    .map((group) => group.split("\n").map((line) => line.trim()).filter(Boolean))
    .filter((group) => group.length)
    .map((group) => {
      const bullets = group.map((line) => line.match(/^(?:[-*•▪◦]|\d+[.)])\s+(.+)$/));
      if (bullets.every(Boolean)) {
        return `<ul>${bullets.map((bullet) => `<li>${esc(bullet[1])}</li>`).join("")}</ul>`;
      }
      return `<p>${group.map(esc).join("<br>")}</p>`;
    })
    .join("");
}

function importedEducationHtml(content) {
  const lines = String(content ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  const institutionPattern = /\b(?:university|college|institute|academy|polytechnic)\b|\b(?:secondary|high|primary)\s+school\b|\bschool\s+(?:of|for)\b|\bschool$/i;
  const datePattern = /\b(?:19|20)\d{2}\b(?:\s*(?:-|–|—|to)\s*(?:present|(?:19|20)\d{2}))?/i;
  const starts = lines
    .map((line, index) => institutionPattern.test(line) ? index : -1)
    .filter((index) => index >= 0);
  if (!starts.length) return importedContentHtml(content);

  const leading = lines.slice(0, starts[0]).join("\n");
  const displayedStarts = state.documentType === "resume" ? starts.slice(0, 3) : starts;
  const entries = displayedStarts.map((start, index) => {
    const originalIndex = starts.indexOf(start);
    const end = starts[originalIndex + 1] ?? lines.length;
    const entryLines = lines.slice(start, end);
    const schoolLine = entryLines.shift();
    let dates = schoolLine.match(datePattern)?.[0] || "";
    const school = schoolLine.replace(datePattern, "").trim();
    const details = [];
    for (const line of entryLines) {
      const date = line.match(datePattern);
      if (date && !dates) dates = date[0];
      const detail = date ? line.replace(datePattern, "").trim() : line;
      if (detail) details.push(detail);
    }
    return `<article class="imported-education-entry">
      <div class="imported-education-heading"><strong>${esc(school)}</strong>${dates ? `<span>${esc(dates)}</span>` : ""}</div>
      ${details.length ? `<p>${details.map(esc).join(" · ")}</p>` : ""}
    </article>`;
  }).join("");

  return `${leading ? importedContentHtml(leading) : ""}${entries}`;
}

function importedResumeEntriesHtml(content) {
  const month = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Sept|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const dateRangePattern = new RegExp(
    `((?:${month})\\.?\\s+\\d{4}\\s*(?:-|–|—|to)\\s*(?:present|(?:${month})\\.?\\s+\\d{4})|(?:19|20)\\d{2}\\s*(?:-|–|—|to)\\s*(?:present|(?:19|20)\\d{2}))`,
    "i"
  );
  const lines = String(content ?? "").split("\n").map((line) => line.trim());
  const entries = [];
  let current = null;
  const leading = [];

  for (const line of lines) {
    if (!line) continue;
    const dateRange = line.match(dateRangePattern);
    if (dateRange && !/^(?:[-*•▪◦]|\d+[.)])\s+/.test(line)) {
      current = {
        title: line.replace(dateRangePattern, "").replace(/[–—-]\s*$/, "").trim(),
        dates: dateRange[0],
        details: [],
        highlights: []
      };
      entries.push(current);
      continue;
    }

    if (!current) {
      leading.push(line);
      continue;
    }

    const bullet = line.match(/^(?:[-*•▪◦]|\d+[.)])\s+(.+)$/);
    if (bullet) {
      current.highlights.push(bullet[1]);
    } else if (current.highlights.length) {
      current.highlights[current.highlights.length - 1] += ` ${line}`;
    } else {
      current.details.push(line);
    }
  }

  if (!entries.length) {
    if (state.documentType === "resume") {
      const shortContent = lines.slice(0, 12).join("\n");
      return importedContentHtml(shortContent);
    }
    return importedContentHtml(content);
  }
  const leadingContent = leading.length ? importedContentHtml(leading.join("\n")) : "";
  const displayedEntries = state.documentType === "resume" ? entries.slice(0, 4) : entries;
  const entryContent = displayedEntries.map((entry) => {
    const highlights = state.documentType === "resume" ? entry.highlights.slice(0, 3) : entry.highlights;
    const details = state.documentType === "resume" ? entry.details.slice(0, 2) : entry.details;
    return `
    <article class="imported-resume-entry">
      <div class="imported-resume-heading"><strong>${esc(entry.title || "Experience")}</strong><span>${esc(entry.dates)}</span></div>
      ${details.length ? `<p class="imported-resume-details">${details.map(esc).join(" · ")}</p>` : ""}
      ${highlights.length ? `<ul class="imported-resume-highlights">${highlights.map((highlight) => `<li>${esc(conciseText(highlight, 24))}</li>`).join("")}</ul>` : ""}
    </article>
  `}).join("");
  return `${leadingContent}${entryContent}`;
}

function repeatedReferenceValues(line) {
  const words = line.split(/\s+/).filter(Boolean);
  const values = [];
  let hasRepeatedGroups = false;
  for (let index = 0; index < words.length;) {
    let repeatedLength = 0;
    let repetitionCount = 0;
    const maxLength = Math.min(8, Math.floor((words.length - index) / 2));
    for (let length = 1; length <= maxLength; length += 1) {
      const first = words.slice(index, index + length);
      let count = 1;
      while (index + (count + 1) * length <= words.length) {
        const next = words.slice(index + count * length, index + (count + 1) * length);
        if (!first.every((word, wordIndex) => word.toLowerCase() === next[wordIndex].toLowerCase())) break;
        count += 1;
      }
      if (count < 2) continue;
      repeatedLength = length;
      repetitionCount = count;
      break;
    }
    if (repeatedLength) {
      hasRepeatedGroups = true;
      const value = words.slice(index, index + repeatedLength).join(" ");
      const copies = Math.max(1, Math.round(repetitionCount / 2));
      for (let copy = 0; copy < copies; copy += 1) values.push(value);
      index += repeatedLength * repetitionCount;
    } else {
      if (values.length) values[values.length - 1] += ` ${words[index]}`;
      else values.push(words[index]);
      index += 1;
    }
  }
  return hasRepeatedGroups ? values : [line.trim()];
}

function importedReferencesHtml(content) {
  const lines = String(content ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  const namesIndex = lines.findIndex((line) => (line.match(/\b(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+/gi) || []).length > 1);
  let names = [];
  if (namesIndex >= 0) {
    const matches = lines[namesIndex].match(/\b(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+.*?(?=\s+\b(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+|$)/gi) || [];
    names = matches
      .filter((name, index, list) => list.findIndex((candidate) => candidate.toLowerCase() === name.toLowerCase()) === index);
    lines.splice(namesIndex, 1);
  }

  if (!names.length) return `<div class="imported-content">${importedContentHtml(content)}</div>`;
  const references = names.map((name) => ({ name, details: [] }));
  for (const line of lines) {
    const values = repeatedReferenceValues(line);
    values.forEach((value, index) => {
      if (references[index]) references[index].details.push(value);
    });
  }
  return `<div class="imported-reference-grid">${references.map((reference) => `
    <article class="imported-reference-card">
      <strong>${esc(reference.name)}</strong>
      ${reference.details.map((detail) => `<div>${esc(detail)}</div>`).join("")}
    </article>
  `).join("")}</div>`;
}

function importedSectionHtml(key) {
  return state.importedSections
    .filter((importedSection) => importedSection.key === key && importedSection.content.trim())
    .map((importedSection) => {
      const title = importedSection.title.trim() || IMPORTED_SECTION_TITLES[key] || "Additional Information";
      let content = key === "education"
        ? importedEducationHtml(importedSection.content)
        : key === "references"
          ? importedReferencesHtml(importedSection.content)
          : key === "experience" || key === "projects"
            ? importedResumeEntriesHtml(importedSection.content)
          : `<div class="imported-content">${importedContentHtml(importedSection.content)}</div>`;
      if (state.documentType === "resume" && ["other", "certifications", "languages"].includes(key)) {
        const limit = key === "languages" ? 6 : 8;
        const lines = importedSection.content.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, limit);
        content = `<div class="imported-content">${importedContentHtml(lines.join("\n"))}</div>`;
      }
      return section(esc(title), content);
    })
    .join("");
}

function combinedSection(title, key, body) {
  return `${importedSectionHtml(key)}${section(title, body)}`;
}

function syncDocumentFormatControls() {
  for (const input of documentTypeInputs) {
    input.checked = input.value === state.documentType;
  }
  resumeModeControl.hidden = state.documentType !== "resume";
  resumeModeInput.value = state.resumeMode;
  documentFormatStatus.textContent = state.documentType === "cv"
    ? "CV selected: the full, detailed record is preserved, with a target length of 2–3 pages."
    : state.resumeMode === "targeted"
      ? "Targeted resume: the upload is condensed for one role, ideally 1 page or 2 when necessary."
      : "General resume: the upload is condensed across transferable skills, ideally 1 page or 2 when necessary.";
  updatePageLengthGuidance();
  renderPreview();
}

function updatePageLengthGuidance() {
  const { minPages, maxPages, label } = state.documentType === "cv"
    ? { minPages: 2, maxPages: 3, label: "CV" }
    : state.resumeMode === "targeted"
      ? { minPages: 1, maxPages: 2, label: "Targeted resume" }
      : { minPages: 1, maxPages: 2, label: "General resume" };
  const hasContent = Boolean(
    state.profile.fullName || state.profile.headline || contactLine(state.profile) ||
    state.profile.summary || state.skills.trim() ||
    ["experience", "projects", "education", "certifications", "references", "languages"]
      .some((key) => state[key].length) ||
    state.importedSections.some((importedSection) => importedSection.content.trim())
  );
  if (!hasContent) {
    pageLengthStatus.textContent = "Add details to see the estimated page count.";
    pageLengthStatus.classList.remove("is-warning");
    return;
  }

  const paper = papers[state.template].cloneNode(true);
  paper.removeAttribute("id");
  pageEstimator.replaceChildren(paper);
  const usablePageHeight = 273 * 96 / 25.4;
  const estimatedPages = Math.max(1, Math.ceil(paper.getBoundingClientRect().height / usablePageHeight));

  if (estimatedPages < minPages) {
    pageLengthStatus.textContent = `Estimated ${estimatedPages} page. A ${label} should be ${minPages}–${maxPages} pages. Add only relevant detail if needed.`;
    pageLengthStatus.classList.add("is-warning");
  } else if (estimatedPages > maxPages) {
    pageLengthStatus.textContent = `Estimated ${estimatedPages} pages, above the ${maxPages}-page ${label} limit. Shorten less relevant content before downloading.`;
    pageLengthStatus.classList.add("is-warning");
  } else {
    pageLengthStatus.textContent = `Estimated ${estimatedPages} ${estimatedPages === 1 ? "page" : "pages"} — within the ${label} target of ${minPages}–${maxPages} pages.`;
    pageLengthStatus.classList.remove("is-warning");
  }
}

function experienceHtml() {
  const entries = state.documentType === "resume" ? state.experience.slice(0, 4) : state.experience;
  return entries.map((job) => {
    const allBullets = lines(job.bullets);
    const bullets = state.documentType === "resume"
      ? allBullets.slice(0, 3).map((bullet) => conciseText(bullet, 24))
      : allBullets;
    const where = [job.company, job.location].filter(Boolean).join(", ");
    const dates = [job.start, job.end].filter(Boolean).join(" – ");
    if (!job.role && !where && !dates && bullets.length === 0) return "";
    return `
      <article class="job">
        <div class="job-top">
          <div>
            <strong>${esc(job.role || "Role")}</strong>
            ${where ? `<div>${esc(where)}</div>` : ""}
          </div>
          ${dates ? `<div class="dates">${esc(dates)}</div>` : ""}
        </div>
        ${bullets.length ? `<ul>${bullets.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}
      </article>
    `;
  }).join("");
}

function educationHtml() {
  const entries = state.documentType === "resume" ? state.education.slice(0, 3) : state.education;
  return entries.map((school) => {
    const dates = [school.start, school.end].filter(Boolean).join(" – ");
    if (!school.school && !school.credential && !dates && !school.detail) return "";
    return `
      <article class="job">
        <div class="edu-top">
          <div>
            <strong>${esc(school.credential || school.school || "Education")}</strong>
            ${school.school && school.credential ? `<div>${esc(school.school)}</div>` : ""}
          </div>
          ${dates ? `<div class="dates">${esc(dates)}</div>` : ""}
        </div>
        ${school.detail ? `<p>${esc(school.detail)}</p>` : ""}
      </article>
    `;
  }).join("");
}

function projectsHtml() {
  const entries = state.documentType === "resume" ? state.projects.slice(0, 3) : state.projects;
  return entries.map((project) => {
    if (!project.name && !project.date && !project.link && !project.details) return "";
    return `
      <article class="job">
        <div class="job-top">
          <strong>${esc(project.name || "Project")}</strong>
          ${project.date ? `<div class="dates">${esc(project.date)}</div>` : ""}
        </div>
        ${project.link ? `<p class="project-link">${esc(project.link)}</p>` : ""}
        ${project.details ? `<p>${esc(state.documentType === "resume" ? conciseText(project.details, 35) : project.details)}</p>` : ""}
      </article>
    `;
  }).join("");
}

function certificationsHtml() {
  const certificates = state.documentType === "resume" ? state.certifications.slice(0, 8) : state.certifications;
  const entries = certificates
    .filter((item) => item.title || item.issuer || item.date)
    .map((item) => `
      <li><strong>${esc(item.title || "Certification")}</strong>${item.issuer ? ` — ${esc(item.issuer)}` : ""}${item.date ? ` (${esc(item.date)})` : ""}</li>
    `);
  return entries.length ? `<ul class="compact-list">${entries.join("")}</ul>` : "";
}

function languagesHtml() {
  const languageEntries = state.documentType === "resume" ? state.languages.slice(0, 6) : state.languages;
  const entries = languageEntries
    .filter((item) => item.name || item.proficiency)
    .map((item) => `<li><strong>${esc(item.name || "Language")}</strong>${item.proficiency ? ` — ${esc(item.proficiency)}` : ""}</li>`);
  return entries.length ? `<ul class="compact-list">${entries.join("")}</ul>` : "";
}

function referencesHtml() {
  const entries = state.references
    .filter((item) => item.name || item.relationship || item.organization || item.email || item.phone)
    .map((item) => {
      const details = [item.relationship, item.organization].filter(Boolean).join(" — ");
      const contact = [item.email, item.phone].filter(Boolean).join(" | ");
      return `
        <article class="reference-entry">
          <strong>${esc(item.name || "Reference")}</strong>
          ${details ? `<div>${esc(details)}</div>` : ""}
          ${contact ? `<div>${esc(contact)}</div>` : ""}
        </article>
      `;
    });
  return entries.length ? entries.join("") : "";
}

function renderPreview() {
  const profile = state.profile;
  const name = profile.fullName.trim() || "Your name";
  const allSkills = skillList(state.skills);
  const skills = state.documentType === "resume"
    ? allSkills.slice(0, state.resumeMode === "targeted" ? 12 : 16)
    : allSkills;
  const summary = state.documentType === "resume"
    ? conciseText(profile.summary, state.resumeMode === "targeted" ? 45 : 55)
    : profile.summary.trim();
  const experience = experienceHtml();
  const projects = projectsHtml();
  const education = educationHtml();
  const certifications = certificationsHtml();
  const references = referencesHtml();
  const languages = languagesHtml();
  const contact = contactLine(profile);
  const isCv = state.documentType === "cv";
  const hasImportedContent = state.importedSections.some((importedSection) => importedSection.content.trim());
  const hasContent = profile.fullName || profile.headline || contact || summary || experience || projects || education || certifications || references || languages || skills.length || hasImportedContent;

  const summaryBlock = section("Summary", summary ? `<p>${esc(summary)}</p>` : "");
  const experienceBlock = combinedSection("Experience", "experience", experience);
  const projectsBlock = combinedSection("Projects", "projects", projects);
  const educationBlock = combinedSection("Education", "education", education);
  const certificationsBlock = combinedSection("Certifications & Training", "certifications", certifications);
  const referencesBlock = combinedSection("References", "references", references);
  const languagesBlock = combinedSection("Languages", "languages", languages);
  const resumeReferencesBlock = isCv ? referencesBlock : "";
  const skillsBlock = section(
    "Skills",
    skills.length ? `<p>${esc(skills.join(", "))}</p>` : ""
  );

  const head = `
    <header>
      <h2 class="name">${esc(name)}</h2>
      ${profile.headline.trim() ? `<p class="headline">${esc(profile.headline.trim())}</p>` : ""}
      ${contact ? `<p class="contact">${esc(contact)}</p>` : ""}
    </header>
  `;

  if (!hasContent) {
    for (const paper of Object.values(papers)) {
      paper.innerHTML = `<p class="empty-preview">Your live preview will appear here as you add your details.</p>`;
    }
    updatePageLengthGuidance();
    updateResumeChecklist();
    return;
  }

  papers.ats.innerHTML = `${head}${summaryBlock}${experienceBlock}${projectsBlock}${educationBlock}${certificationsBlock}${skillsBlock}${languagesBlock}${resumeReferencesBlock}`;
  const modernPhoto = photoMarkup(profile, "modern-photo") || (
    state.showDemoPortrait
      ? '<div class="profile-photo modern-photo demo-portrait" role="img" aria-label="Example portrait placeholder">MK</div>'
      : ""
  );
  const sideSkills = skills.length
    ? `<ul class="chips">${skills.map((skill) => `<li>${esc(skill)}</li>`).join("")}</ul>`
    : "";
  papers.modern.innerHTML = `
    <div class="modern-layout">
      <aside class="side">
        ${modernPhoto}
        <h2 class="name">${esc(name)}</h2>
        ${profile.headline.trim() ? `<p class="side-headline">${esc(profile.headline.trim())}</p>` : ""}
        ${section("Contact", contactParts(profile))}
        ${section("Skills", sideSkills)}
        ${languagesBlock}
      </aside>
      <div class="main">
        ${summaryBlock}
        ${experienceBlock}
        ${projectsBlock}
        ${educationBlock}
        ${certificationsBlock}
        ${resumeReferencesBlock}
      </div>
    </div>
  `;
  papers.executive.innerHTML = `
    <div class="executive-header${profile.photoDataUrl ? " has-photo" : ""}">
      <div class="executive-identity">
        <h2 class="name">${esc(name)}</h2>
        ${profile.headline.trim() ? `<p class="headline">${esc(profile.headline.trim())}</p>` : ""}
        ${contact ? `<p class="contact">${esc(contact)}</p>` : ""}
      </div>
      ${photoMarkup(profile, "executive-photo")}
    </div>
    <div class="executive-rule"></div>
    ${summaryBlock}${experienceBlock}${projectsBlock}${educationBlock}${certificationsBlock}${skillsBlock}${languagesBlock}${resumeReferencesBlock}
  `;
  papers.creative.innerHTML = `
    <header class="creative-header">
      <div class="creative-identity">
        <h2 class="name">${esc(name)}</h2>
        ${profile.headline.trim() ? `<p class="headline">${esc(profile.headline.trim())}</p>` : ""}
        ${contact ? `<p class="contact">${esc(contact)}</p>` : ""}
      </div>
      ${photoMarkup(profile, "creative-photo")}
    </header>
    <div class="creative-layout">
      <aside class="creative-side">${section("Skills", sideSkills)}${languagesBlock}</aside>
      <div class="creative-main">${summaryBlock}${experienceBlock}${projectsBlock}${educationBlock}${certificationsBlock}${resumeReferencesBlock}</div>
    </div>
  `;
  updatePageLengthGuidance();
  updateResumeChecklist();
}

function resizePaperPreviews() {
  for (const paper of Object.values(papers)) {
    const frame = paper.parentElement;
    const scale = Math.min(0.42, frame.clientWidth / paper.offsetWidth);
    paper.style.setProperty("--preview-scale", String(scale));
    frame.style.height = `${Math.ceil(Math.min(470, paper.offsetHeight * scale))}px`;
  }
}

function openTemplatePreview(template) {
  state.template = template;
  updatePageLengthGuidance();
  fillProfile();
  templateModalTitle.textContent = TEMPLATE_NAMES[template];
  templateModalStatus.textContent = "Close to choose another design";
  templateModalPaper.className = `paper template-${template}`;
  templateModalPaper.innerHTML = papers[template].innerHTML;
  if (!templateModal.open) templateModal.showModal();
}

function moveTemplatePreview(direction) {
  const templateKeys = Object.keys(TEMPLATE_NAMES);
  const currentIndex = templateKeys.indexOf(state.template);
  const nextIndex = (currentIndex + direction + templateKeys.length) % templateKeys.length;
  openTemplatePreview(templateKeys[nextIndex]);
}

function updateResumeChecklist() {
  const checks = [
    ["Full name", Boolean(state.profile.fullName.trim())],
    ["Email or phone", Boolean(state.profile.email.trim() || state.profile.phone.trim())],
    ["Target role", Boolean(state.profile.headline.trim())],
    ["Professional summary", Boolean(state.profile.summary.trim())],
    ["Relevant experience or projects", hasAnyEntryValue(state.experience, ["role", "company", "bullets"]) || hasAnyEntryValue(state.projects, ["name", "details"]) || hasImportedSection("experience") || hasImportedSection("projects")],
    ["Education or certifications", hasAnyEntryValue(state.education, ["school", "credential"]) || hasAnyEntryValue(state.certifications, ["title", "issuer"]) || hasImportedSection("education") || hasImportedSection("certifications")],
    ["Relevant skills", Boolean(skillList(state.skills).length)]
  ];
  const completed = checks.filter(([, done]) => done).length;
  document.querySelector("#quality-summary").textContent = `${completed} of ${checks.length} coverage items present.`;
  document.querySelector("#quality-checklist").innerHTML = checks.map(([label, done]) => `
    <li class="${done ? "is-complete" : ""}">
      <span class="check-state">${done ? "Done" : "Add"}</span>
      <span>${label}</span>
    </li>
  `).join("");
}

function hasImportedSection(key) {
  return state.importedSections.some((importedSection) => importedSection.key === key && importedSection.content.trim());
}

function hasAnyEntryValue(entries, fields) {
  return entries.some((entry) => fields.some((field) => String(entry[field] ?? "").trim()));
}

function updateKeywordSuggestions() {
  const description = document.querySelector("#job-description").value.trim();
  const summary = document.querySelector("#keyword-summary");
  const list = document.querySelector("#keyword-suggestions");
  if (description.length < 30) {
    summary.textContent = "Add a job description to see relevant terms to review.";
    list.replaceChildren();
    return;
  }

  const ignoredTerms = new Set("about after all also an and any are as at be been being both but by can candidate candidates including into its more most not of on or our role should some such than that the their them then there these they this those through to under use using we what when where which who with work your".split(" "));
  const priorityTerms = new Set("analytics analysis accounting administration c# c++ customer design development engineering excel finance go leadership logistics marketing networking project programming python r reporting research sales security software sql support testing training".split(" "));
  const tokens = description.toLowerCase().match(/[a-z][a-z0-9+#.-]*/g) || [];
  const counts = new Map();
  for (const token of tokens) {
    const term = token.replace(/[.-]+$/g, "");
    if (ignoredTerms.has(term) || term.length < 4 && !priorityTerms.has(term)) continue;
    counts.set(term, (counts.get(term) || 0) + 1);
  }

  const resumeText = [
    ...Object.entries(state.profile).filter(([key]) => key !== "photoDataUrl").map(([, value]) => value),
    state.skills,
    ...state.importedSections.map((section) => section.content),
    ...state.experience.flatMap((item) => Object.entries(item).filter(([key]) => key !== "id").map(([, value]) => value)),
    ...state.projects.flatMap((item) => Object.entries(item).filter(([key]) => key !== "id").map(([, value]) => value)),
    ...state.education.flatMap((item) => Object.entries(item).filter(([key]) => key !== "id").map(([, value]) => value)),
    ...state.certifications.flatMap((item) => Object.entries(item).filter(([key]) => key !== "id").map(([, value]) => value)),
    ...state.references.flatMap((item) => Object.entries(item).filter(([key]) => key !== "id").map(([, value]) => value)),
    ...state.languages.flatMap((item) => Object.entries(item).filter(([key]) => key !== "id").map(([, value]) => value))
  ].filter((value) => typeof value === "string").join(" ").toLowerCase();

  const missingTerms = Array.from(counts.entries())
    .filter(([term, count]) => (count > 1 || priorityTerms.has(term)) && !hasKeyword(resumeText, term))
    .sort((left, right) => right[1] - left[1])
    .slice(0, 10)
    .map(([term]) => term);

  if (!missingTerms.length) {
    summary.textContent = "No repeated or common job terms are missing from the current CV. Review the description for role-specific language.";
    list.replaceChildren();
    return;
  }
  summary.textContent = `${missingTerms.length} job terms to review. Add only those that accurately describe your skills or experience.`;
  list.innerHTML = missingTerms.map((term) => `<li>${esc(term)}</li>`).join("");
}

function hasKeyword(text, term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i").test(text);
}

function contactParts(profile) {
  const parts = [
    ["Email", profile.email],
    ["Phone", profile.phone],
    ["Location", profile.location],
    ["Web", profile.website]
  ].filter(([, value]) => value.trim());
  if (!parts.length) return "";
  return parts.map(([label, value]) => `<p><strong>${label}</strong><br>${esc(value.trim())}</p>`).join("");
}

function photoMarkup(profile, className = "") {
  if (!profile.photoDataUrl) return "";
  const alt = profile.fullName.trim() ? `${profile.fullName.trim()} profile photo` : "Profile photo";
  return `<img class="profile-photo ${className}" src="${esc(profile.photoDataUrl)}" alt="${esc(alt)}">`;
}

function preparePhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The selected photo could not be read."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("The selected file is not a supported image."));
      image.onload = () => {
        const scale = Math.min(1, 720 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Your browser could not prepare the selected photo."));
          return;
        }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function updateItem(kind, id, name, value) {
  const item = state[kind].find((entry) => entry.id === id);
  if (item) item[name] = value;
}

editor.addEventListener("input", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  if (target.id === "job-description") return;

  if (target.id === "skills") {
    state.skills = target.value;
  } else if (target.dataset.profile !== undefined) {
    state.profile[target.name] = target.value;
  } else {
    const card = target.closest("[data-kind]");
    if (card) updateItem(card.dataset.kind, card.dataset.id, target.name, target.value);
  }

  renderPreview();
});

editor.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove]");
  if (!button) return;
  const card = button.closest("[data-kind]");
  const kind = button.dataset.remove;
  state[kind] = state[kind].filter((entry) => entry.id !== card.dataset.id);
  renderLists();
  renderPreview();
});

document.querySelector("#add-experience").addEventListener("click", () => {
  state.experience.push({ id: uid(), role: "", company: "", location: "", start: "", end: "", bullets: "" });
  renderLists();
  renderPreview();
});

document.querySelector("#add-project").addEventListener("click", () => {
  state.projects.push({ id: uid(), name: "", date: "", link: "", details: "" });
  renderLists();
  renderPreview();
});

document.querySelector("#add-education").addEventListener("click", () => {
  state.education.push({ id: uid(), school: "", credential: "", start: "", end: "", detail: "" });
  renderLists();
  renderPreview();
});

document.querySelector("#add-certification").addEventListener("click", () => {
  state.certifications.push({ id: uid(), title: "", issuer: "", date: "" });
  renderLists();
  renderPreview();
});

document.querySelector("#add-reference").addEventListener("click", () => {
  state.references.push({ id: uid(), name: "", relationship: "", organization: "", email: "", phone: "" });
  renderLists();
  renderPreview();
});

document.querySelector("#add-language").addEventListener("click", () => {
  state.languages.push({ id: uid(), name: "", proficiency: "" });
  renderLists();
  renderPreview();
});

document.querySelector("#job-description").addEventListener("input", updateKeywordSuggestions);
for (const input of documentTypeInputs) {
  input.addEventListener("change", () => {
    if (!input.checked) return;
    state.documentType = input.value;
    syncDocumentFormatControls();
  });
}
resumeModeInput.addEventListener("change", () => {
  state.resumeMode = resumeModeInput.value;
  syncDocumentFormatControls();
});

resumeUpload.addEventListener("change", async () => {
  const file = resumeUpload.files[0];
  if (!file) return;

  const extension = file.name.split(".").pop().toLowerCase();
  if (!["pdf", "docx"].includes(extension)) {
    resumeImportStatus.textContent = "Choose a PDF or DOCX file.";
    resumeImportStatus.className = "import-status is-error";
    resumeUpload.value = "";
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    resumeImportStatus.textContent = "Choose a file smaller than 20 MB.";
    resumeImportStatus.className = "import-status is-error";
    resumeUpload.value = "";
    return;
  }
  if (file.size === 0) {
    resumeImportStatus.textContent = "The selected file is empty. Choose another CV.";
    resumeImportStatus.className = "import-status is-error";
    resumeUpload.value = "";
    return;
  }
  if (hasResumeData(state) && !window.confirm("Importing this CV will replace the resume currently in the editor. Continue?")) {
    resumeImportStatus.textContent = "Import cancelled. Your current CV is unchanged.";
    resumeImportStatus.className = "import-status";
    resumeUpload.value = "";
    return;
  }

  const importVersion = ++resumeImportVersion;
  resumeUpload.disabled = true;
  printButton.disabled = true;
  modalPrintButton.disabled = true;
  resumeImportStatus.textContent = `Reading ${file.name} in this tab…`;
  resumeImportStatus.className = "import-status";
  try {
    const extractedText = extension === "pdf"
      ? await extractPdfText(file)
      : await extractDocxText(file);
    if (importVersion !== resumeImportVersion) return;
    if (extractedText.length > 1000000) {
      throw new Error("The extracted text is too large for this editor to safely handle. Please upload a shorter CV.");
    }
    const parsed = parseImportedResume(extractedText);
    const importedState = blankState();
    importedState.template = state.template;
    importedState.accent = state.accent;
    importedState.documentType = state.documentType;
    importedState.resumeMode = state.resumeMode;
    importedState.profile = parsed.profile;
    importedState.skills = parsed.skills;
    importedState.importedSections = parsed.importedSections;
    state = importedState;
    photoInput.value = "";
    renderLists();
    fillProfile();
    renderPreview();
    updateKeywordSuggestions();
    const sectionCount = parsed.importedSections.length + (parsed.profile.summary ? 1 : 0) + (parsed.skills ? 1 : 0);
    const formatMessage = state.documentType === "cv"
      ? "Formatted as a detailed CV; the preview retains the full record and targets 2–3 pages."
      : `Formatted as a concise ${state.resumeMode} resume; the preview targets 1–2 pages.`;
    resumeImportStatus.textContent = `Imported ${file.name}. ${sectionCount} sections found. ${formatMessage} Review the extracted text below and check each template preview.`;
    resumeImportStatus.className = "import-status is-success";
    importedSectionsList.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (error) {
    if (importVersion !== resumeImportVersion) return;
    resumeImportStatus.textContent = `Could not import this file. ${error.message}`;
    resumeImportStatus.className = "import-status is-error";
  } finally {
    if (importVersion === resumeImportVersion) {
      resumeUpload.disabled = false;
      resumeUpload.value = "";
      printButton.disabled = false;
      modalPrintButton.disabled = false;
    }
  }
});

photoInput.addEventListener("change", async () => {
  const file = photoInput.files[0];
  if (!file) return;
  const importVersion = ++photoImportVersion;
  const supportedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!supportedTypes.includes(file.type)) {
    photoStatus.textContent = "Choose a JPG, PNG, or WebP image.";
    photoInput.value = "";
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    photoStatus.textContent = "Choose an image smaller than 8 MB.";
    photoInput.value = "";
    return;
  }

  photoInput.disabled = true;
  photoStatus.textContent = "Preparing your photo…";
  try {
    const photoDataUrl = await preparePhoto(file);
    if (importVersion !== photoImportVersion) return;
    state.profile.photoDataUrl = photoDataUrl;
    state.showDemoPortrait = false;
    fillProfile();
    renderPreview();
  } catch (error) {
    if (importVersion !== photoImportVersion) return;
    photoStatus.textContent = error.message;
    photoInput.value = "";
  } finally {
    photoInput.disabled = false;
  }
});

removePhotoButton.addEventListener("click", () => {
  photoImportVersion += 1;
  state.profile.photoDataUrl = "";
  state.showDemoPortrait = false;
  photoInput.value = "";
  fillProfile();
  renderPreview();
});

document.querySelector(".preview-grid").addEventListener("click", (event) => {
  const button = event.target.closest("[data-select-template]");
  if (button) {
    openTemplatePreview(button.dataset.selectTemplate);
    return;
  }
  const option = event.target.closest(".preview-option");
  if (option) openTemplatePreview(option.dataset.option);
});

accentInput.addEventListener("input", () => {
  state.accent = accentInput.value;
  fillProfile();
  renderPreview();
});

document.querySelector("#example").addEventListener("click", () => {
  cancelPendingResumeImport();
  photoImportVersion += 1;
  photoInput.value = "";
  document.querySelector("#job-description").value = "";
  state = exampleState();
  fillProfile();
  renderLists();
  renderPreview();
  updateKeywordSuggestions();
  syncDocumentFormatControls();
});

document.querySelector("#reset").addEventListener("click", () => {
  if (!confirm("Clear this resume from the page?")) return;
  clearResumeDraft("Your CV draft was cleared from this tab.");
});

document.querySelector("#close-template-modal").addEventListener("click", () => {
  templateModal.close();
});

printButton.addEventListener("click", () => {
  window.print();
});

modalPrintButton.addEventListener("click", () => {
  window.print();
});

window.addEventListener("afterprint", () => {
  clearResumeDraft("The PDF dialog closed. Your CV draft has been cleared from this tab.");
});

templateModal.addEventListener("click", (event) => {
  if (event.target === templateModal) templateModal.close();
});

document.querySelector("#previous-template").addEventListener("click", () => moveTemplatePreview(-1));
document.querySelector("#next-template").addEventListener("click", () => moveTemplatePreview(1));

fillProfile();
renderLists();
renderPreview();
updateKeywordSuggestions();
syncDocumentFormatControls();
const previewObserver = new ResizeObserver(resizePaperPreviews);
for (const paper of Object.values(papers)) {
  previewObserver.observe(paper.parentElement);
  previewObserver.observe(paper);
}
window.addEventListener("resize", resizePaperPreviews);
resizePaperPreviews();
