import { EXTRA_SYLLABUS } from './boardline-cbse.mjs';

const maths = 'Real numbers|Polynomials|Pair of linear equations|Quadratic equations|Arithmetic progressions|Triangles|Coordinate geometry|Trigonometric ratios and identities|Heights and distances|Tangents to circles|Areas related to circles|Surface areas and volumes|Statistics|Probability';
const topics = {
  ...EXTRA_SYLLABUS,
  '041': maths,
  '241': maths,
  '086': 'Chemical reactions and equations|Acids, bases and salts|Metals and non-metals|Carbon and its compounds|Life processes|Control and coordination|Reproduction|Heredity|Reflection and refraction|The human eye and light phenomena|Electricity|Magnetic effects of electric current|Ecosystems and waste management',
  '184': 'Reading comprehension and case-based passages|Grammar and editing|Formal letter writing|Analytical paragraph|A Letter to God|Nelson Mandela: Long Walk to Freedom|Two Stories About Flying|From the Diary of Anne Frank|Glimpses of India|Mijbil the Otter|Madam Rides the Bus|The Sermon at Benares|The Proposal|Dust of Snow and Fire and Ice|A Tiger in the Zoo and How to Tell Wild Animals|The Ball Poem and Amanda!|The Trees and Fog|The Tale of Custard the Dragon and For Anne Gregory|A Triumph of Surgery and The Thief’s Story|The Midnight Visitor and A Question of Trust|Footprints Without Feet and The Making of a Scientist|The Necklace and Bholi|The Book That Saved the Earth',
  '087': 'Nationalism in Europe|Nationalism in India|The making of a global world|Print culture|Resources and development|Forests and wildlife|Water resources|Agriculture|Minerals and energy|Manufacturing industries|Transport and trade map practice|Power sharing|Federalism|Gender, religion and caste|Political parties|Outcomes of democracy|Development|Sectors of the Indian economy|Money and credit|Globalisation and the Indian economy|History and geography map practice',
};

export function syllabusDraft(exam, today, existingTopics = []) {
  if (!Object.hasOwn(topics, exam.presetCode)) return [];
  const existing = new Set(existingTopics.filter((topic) => topic.examId === exam.id).map((topic) => topic.title.toLowerCase()));
  const pending = topics[exam.presetCode].split('|').filter((title) => !existing.has(title.toLowerCase()));
  const day = 86_400_000;
  const first = Date.parse(today + 'T00:00:00Z');
  const last = Date.parse(exam.date + 'T00:00:00Z');
  const days = Math.max(0, Math.floor((last - first) / day) - 3);
  return pending.map((title, index) => ({
    title,
    targetDate: new Date(Math.min(last, first + Math.floor(days * index / Math.max(1, pending.length - 1)) * day)).toISOString().slice(0, 10),
    minutes: 35,
  }));
}
