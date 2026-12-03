import type { CefrLevel, SkillKey } from '@webenglish/shared';

export interface LevelQuestion { id: string; target: string; level: CefrLevel; skill: SkillKey; prompt: string; options: string[]; correct: number }
// Curated diagnostic questions; objective evidence covers only the skills actually tested.
export const LEVEL_QUESTION_BANK: LevelQuestion[] = [
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "I ___ a student.",
    "options": [
      "am",
      "is",
      "are",
      "be"
    ],
    "correct": 0,
    "id": "ported-001",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "vocabulary",
    "prompt": "Choose the plural form of 'child'.",
    "options": [
      "childs",
      "children",
      "childes",
      "child"
    ],
    "correct": 1,
    "id": "ported-002",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "reading",
    "prompt": "Lan gets up at seven. What time does Lan get up?",
    "options": [
      "At six",
      "At seven",
      "At eight",
      "At nine"
    ],
    "correct": 1,
    "id": "ported-003",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "They ___ from Vietnam.",
    "options": [
      "is",
      "am",
      "are",
      "be"
    ],
    "correct": 2,
    "id": "ported-004",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "vocabulary",
    "prompt": "Which word names a place where you borrow books?",
    "options": [
      "library",
      "hospital",
      "station",
      "factory"
    ],
    "correct": 0,
    "id": "ported-005",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "reading",
    "prompt": "Ben has a red bicycle. What colour is his bicycle?",
    "options": [
      "Blue",
      "Green",
      "Red",
      "Black"
    ],
    "correct": 2,
    "id": "ported-006",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "My sister ___ two cats.",
    "options": [
      "have",
      "has",
      "having",
      "is have"
    ],
    "correct": 1,
    "id": "ported-007",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "vocabulary",
    "prompt": "Choose the food item.",
    "options": [
      "chair",
      "bread",
      "shirt",
      "clock"
    ],
    "correct": 1,
    "id": "ported-008",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "reading",
    "prompt": "The café closes at six. When does it close?",
    "options": [
      "At five",
      "At six",
      "At seven",
      "At eight"
    ],
    "correct": 1,
    "id": "ported-009",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "___ you like coffee?",
    "options": [
      "Do",
      "Does",
      "Are",
      "Is"
    ],
    "correct": 0,
    "id": "ported-010",
    "level": "A1"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "We ___ to the museum yesterday.",
    "options": [
      "go",
      "went",
      "gone",
      "going"
    ],
    "correct": 1,
    "id": "ported-011",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "vocabulary",
    "prompt": "Choose the opposite of 'expensive'.",
    "options": [
      "cheap",
      "large",
      "modern",
      "heavy"
    ],
    "correct": 0,
    "id": "ported-012",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "reading",
    "prompt": "It was raining, so Mai took an umbrella. Why did she take it?",
    "options": [
      "It was sunny",
      "It was raining",
      "It was cold",
      "It was windy"
    ],
    "correct": 1,
    "id": "ported-013",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "There isn't ___ milk in the fridge.",
    "options": [
      "many",
      "much",
      "a few",
      "several"
    ],
    "correct": 1,
    "id": "ported-014",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "vocabulary",
    "prompt": "A person who serves food in a restaurant is a ___.",
    "options": [
      "pilot",
      "waiter",
      "dentist",
      "farmer"
    ],
    "correct": 1,
    "id": "ported-015",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "reading",
    "prompt": "Nam missed the bus, so he walked to school. How did he reach school?",
    "options": [
      "By bus",
      "By car",
      "On foot",
      "By bike"
    ],
    "correct": 2,
    "id": "ported-016",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "This book is ___ than that one.",
    "options": [
      "interesting",
      "more interesting",
      "most interesting",
      "interest"
    ],
    "correct": 1,
    "id": "ported-017",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "vocabulary",
    "prompt": "Choose the word closest to 'begin'.",
    "options": [
      "finish",
      "start",
      "forget",
      "leave"
    ],
    "correct": 1,
    "id": "ported-018",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "reading",
    "prompt": "Hoa is saving money because she wants to buy a laptop. Why is she saving?",
    "options": [
      "To travel",
      "To buy a laptop",
      "To study abroad",
      "To pay rent"
    ],
    "correct": 1,
    "id": "ported-019",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "Have you ever ___ sushi?",
    "options": [
      "eat",
      "ate",
      "eaten",
      "eating"
    ],
    "correct": 2,
    "id": "ported-020",
    "level": "A2"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "She has lived here ___ 2020.",
    "options": [
      "for",
      "since",
      "during",
      "from"
    ],
    "correct": 1,
    "id": "ported-021",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "vocabulary",
    "prompt": "The meeting was put off. 'Put off' means ___.",
    "options": [
      "cancel forever",
      "postpone",
      "start early",
      "record"
    ],
    "correct": 1,
    "id": "ported-022",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "reading",
    "prompt": "The shop extended its hours because customer demand increased. What caused the change?",
    "options": [
      "Lower prices",
      "More demand",
      "Fewer staff",
      "A holiday"
    ],
    "correct": 1,
    "id": "ported-023",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "If it rains, we ___ at home.",
    "options": [
      "stayed",
      "stay",
      "will stay",
      "would stay"
    ],
    "correct": 2,
    "id": "ported-024",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'reliable'?",
    "options": [
      "dependable",
      "expensive",
      "ordinary",
      "nervous"
    ],
    "correct": 0,
    "id": "ported-025",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "reading",
    "prompt": "The course is popular because it combines theory with practical projects. What attracts learners?",
    "options": [
      "Short lessons only",
      "A mix of theory and practice",
      "Free travel",
      "No assessment"
    ],
    "correct": 1,
    "id": "ported-026",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "I wish I ___ more free time.",
    "options": [
      "have",
      "had",
      "will have",
      "am having"
    ],
    "correct": 1,
    "id": "ported-027",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "vocabulary",
    "prompt": "To 'look after' someone means to ___.",
    "options": [
      "search for them",
      "take care of them",
      "argue with them",
      "follow them"
    ],
    "correct": 1,
    "id": "ported-028",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "reading",
    "prompt": "Online sales rose after the company improved its delivery service. What happened first?",
    "options": [
      "Sales rose",
      "Delivery improved",
      "Prices doubled",
      "Stores closed"
    ],
    "correct": 1,
    "id": "ported-029",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "The report ___ by Friday.",
    "options": [
      "must finish",
      "must be finished",
      "must finishing",
      "must have finish"
    ],
    "correct": 1,
    "id": "ported-030",
    "level": "B1"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "If I had known, I ___ you earlier.",
    "options": [
      "would call",
      "would have called",
      "called",
      "had called"
    ],
    "correct": 1,
    "id": "ported-031",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'mitigate'?",
    "options": [
      "worsen",
      "measure",
      "reduce",
      "predict"
    ],
    "correct": 2,
    "id": "ported-032",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "reading",
    "prompt": "Despite initial resistance, flexible working improved both retention and productivity. What is implied?",
    "options": [
      "The policy failed",
      "The benefits followed early doubt",
      "Productivity fell",
      "Everyone agreed immediately"
    ],
    "correct": 1,
    "id": "ported-033",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "Rarely ___ such a convincing presentation.",
    "options": [
      "I saw",
      "have I seen",
      "I have seen",
      "did I seeing"
    ],
    "correct": 1,
    "id": "ported-034",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "vocabulary",
    "prompt": "Choose the closest meaning to 'feasible'.",
    "options": [
      "practical",
      "harmful",
      "unexpected",
      "temporary"
    ],
    "correct": 0,
    "id": "ported-035",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "reading",
    "prompt": "The reform produced modest gains, yet its long-term effect remains uncertain. Which summary is best?",
    "options": [
      "It completely failed",
      "It had some benefits but future impact is unclear",
      "It solved every problem",
      "It was never implemented"
    ],
    "correct": 1,
    "id": "ported-036",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "She denied ___ the confidential file.",
    "options": [
      "to copy",
      "copy",
      "having copied",
      "to have copy"
    ],
    "correct": 2,
    "id": "ported-037",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "vocabulary",
    "prompt": "A 'substantial' change is ___.",
    "options": [
      "minor",
      "significant",
      "accidental",
      "invisible"
    ],
    "correct": 1,
    "id": "ported-038",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "reading",
    "prompt": "The city expanded cycle lanes, whereas car use remained stable. What changed?",
    "options": [
      "Car use disappeared",
      "Cycling infrastructure increased",
      "Roads were closed",
      "Public transport stopped"
    ],
    "correct": 1,
    "id": "ported-039",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "No sooner had we arrived ___ the meeting started.",
    "options": [
      "when",
      "than",
      "then",
      "that"
    ],
    "correct": 1,
    "id": "ported-040",
    "level": "B2"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "Scarcely ___ the announcement when the questions began.",
    "options": [
      "had she finished",
      "she had finished",
      "did she finish",
      "she finished"
    ],
    "correct": 0,
    "id": "ported-041",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "vocabulary",
    "prompt": "Which word best means 'present everywhere'?",
    "options": [
      "sporadic",
      "ubiquitous",
      "tentative",
      "obsolete"
    ],
    "correct": 1,
    "id": "ported-042",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "reading",
    "prompt": "The author concedes the policy's short-term cost while stressing its structural benefits. What is the stance?",
    "options": [
      "Entirely dismissive",
      "Conditionally supportive",
      "Completely neutral",
      "Unaware of costs"
    ],
    "correct": 1,
    "id": "ported-043",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "Were the data ___ independently, the conclusion might change.",
    "options": [
      "verify",
      "verified",
      "verifying",
      "to verify"
    ],
    "correct": 1,
    "id": "ported-044",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'equivocal'?",
    "options": [
      "ambiguous",
      "generous",
      "immediate",
      "accurate"
    ],
    "correct": 0,
    "id": "ported-045",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "reading",
    "prompt": "The proposal is elegant in theory but rests on assumptions that have yet to be tested. What is the criticism?",
    "options": [
      "It is badly written",
      "Its foundations lack evidence",
      "It is too inexpensive",
      "It has already succeeded"
    ],
    "correct": 1,
    "id": "ported-046",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "Had it not been for her intervention, the talks ___.",
    "options": [
      "collapse",
      "would have collapsed",
      "will collapse",
      "had collapse"
    ],
    "correct": 1,
    "id": "ported-047",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "vocabulary",
    "prompt": "To 'corroborate' a claim is to ___.",
    "options": [
      "contradict it",
      "support it with evidence",
      "publish it anonymously",
      "simplify its language"
    ],
    "correct": 1,
    "id": "ported-048",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "reading",
    "prompt": "By foregrounding exceptions, the author challenges the apparent universality of the rule. What is being questioned?",
    "options": [
      "The rule's broad applicability",
      "The author's identity",
      "The data format",
      "The publication date"
    ],
    "correct": 0,
    "id": "ported-049",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "So compelling ___ that the committee approved it unanimously.",
    "options": [
      "the evidence was",
      "was the evidence",
      "did the evidence",
      "the evidence did"
    ],
    "correct": 1,
    "id": "ported-050",
    "level": "C1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "reading",
    "prompt": "A paragraph mainly lists causes of urban congestion. Its purpose is to ___.",
    "options": [
      "give solutions",
      "explain reasons",
      "compare cities",
      "describe a journey"
    ],
    "correct": 1,
    "id": "ported-051",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "writing",
    "prompt": "Which phrase best introduces an overview in Task 1?",
    "options": [
      "Overall, it is clear that",
      "I strongly believe",
      "Once upon a time",
      "For example only"
    ],
    "correct": 0,
    "id": "ported-052",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "vocabulary",
    "prompt": "Choose the best synonym for 'increase'.",
    "options": [
      "decline",
      "rise",
      "remain",
      "divide"
    ],
    "correct": 1,
    "id": "ported-053",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "grammar",
    "prompt": "The number of visitors ___ steadily last year.",
    "options": [
      "increase",
      "increased",
      "increasing",
      "has increase"
    ],
    "correct": 1,
    "id": "ported-054",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "writing",
    "prompt": "Which is the clearest topic sentence?",
    "options": [
      "There are many things.",
      "Public transport offers several environmental benefits.",
      "This essay is an essay.",
      "People have opinions."
    ],
    "correct": 1,
    "id": "ported-055",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "reading",
    "prompt": "The phrase 'a growing concern' means the issue is ___.",
    "options": [
      "becoming more worrying",
      "fully solved",
      "unrelated",
      "getting smaller"
    ],
    "correct": 0,
    "id": "ported-056",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "vocabulary",
    "prompt": "Choose the best word: The chart ___ changes in population.",
    "options": [
      "shows",
      "makes",
      "does",
      "takes"
    ],
    "correct": 0,
    "id": "ported-057",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "grammar",
    "prompt": "Many students ___ part-time while studying.",
    "options": [
      "works",
      "work",
      "working",
      "has worked"
    ],
    "correct": 1,
    "id": "ported-058",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "writing",
    "prompt": "Which connector introduces a contrast?",
    "options": [
      "Therefore",
      "However",
      "For example",
      "Similarly"
    ],
    "correct": 1,
    "id": "ported-059",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "reading",
    "prompt": "If demand remained stable, it ___.",
    "options": [
      "changed rapidly",
      "did not change much",
      "fell to zero",
      "became unknown"
    ],
    "correct": 1,
    "id": "ported-060",
    "level": "B1"
  },
  {
    "target": "IELTS 6.5",
    "skill": "writing",
    "prompt": "Which sentence shows the clearest comparison?",
    "options": [
      "Cars are good.",
      "Car use was twice as high as bus use.",
      "There were cars.",
      "Transport changed."
    ],
    "correct": 1,
    "id": "ported-061",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "reading",
    "prompt": "If a writer says a result is 'not conclusive', the evidence is ___.",
    "options": [
      "final",
      "insufficient for certainty",
      "false",
      "unrelated"
    ],
    "correct": 1,
    "id": "ported-062",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "vocabulary",
    "prompt": "Choose the best academic collocation.",
    "options": [
      "do a conclusion",
      "draw a conclusion",
      "make a research",
      "take an evidence"
    ],
    "correct": 1,
    "id": "ported-063",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "grammar",
    "prompt": "The proposal, ___ was revised twice, was finally approved.",
    "options": [
      "that",
      "what",
      "which",
      "where"
    ],
    "correct": 2,
    "id": "ported-064",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "writing",
    "prompt": "Which thesis statement presents a balanced position?",
    "options": [
      "This is obviously wrong.",
      "Although the policy has costs, its long-term benefits are greater.",
      "Policies exist everywhere.",
      "I will discuss things."
    ],
    "correct": 1,
    "id": "ported-065",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "reading",
    "prompt": "When findings are 'consistent with' a theory, they ___.",
    "options": [
      "support but do not necessarily prove it",
      "disprove it",
      "ignore it",
      "replace all evidence"
    ],
    "correct": 0,
    "id": "ported-066",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "vocabulary",
    "prompt": "Choose the best replacement for 'a big problem' in academic writing.",
    "options": [
      "a huge thing",
      "a significant issue",
      "bad stuff",
      "a giant trouble"
    ],
    "correct": 1,
    "id": "ported-067",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "grammar",
    "prompt": "Were governments to invest more, emissions ___ decline.",
    "options": [
      "may",
      "must have",
      "had",
      "are"
    ],
    "correct": 0,
    "id": "ported-068",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "writing",
    "prompt": "Which sentence avoids an unsupported absolute claim?",
    "options": [
      "Technology always improves education.",
      "Technology can improve access in some contexts.",
      "Technology solves everything.",
      "Nobody rejects technology."
    ],
    "correct": 1,
    "id": "ported-069",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "reading",
    "prompt": "A 'marginal improvement' is one that is ___.",
    "options": [
      "small",
      "immediate",
      "unmeasurable",
      "negative"
    ],
    "correct": 0,
    "id": "ported-070",
    "level": "B2"
  },
  {
    "target": "IELTS 7.5",
    "skill": "writing",
    "prompt": "Which phrase appropriately hedges an academic claim?",
    "options": [
      "This proves forever",
      "This may indicate that",
      "Everyone knows",
      "It is absolutely certain"
    ],
    "correct": 1,
    "id": "ported-071",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "reading",
    "prompt": "An author presents a counterargument before rebutting it mainly to ___.",
    "options": [
      "avoid a conclusion",
      "strengthen a nuanced position",
      "change the topic",
      "repeat evidence"
    ],
    "correct": 1,
    "id": "ported-072",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "vocabulary",
    "prompt": "Choose the closest meaning to 'exacerbate'.",
    "options": [
      "alleviate",
      "worsen",
      "observe",
      "clarify"
    ],
    "correct": 1,
    "id": "ported-073",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "grammar",
    "prompt": "Not until the final stage ___ the flaw.",
    "options": [
      "they detected",
      "did they detect",
      "they had detect",
      "were they detecting"
    ],
    "correct": 1,
    "id": "ported-074",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "writing",
    "prompt": "Which sentence synthesizes two perspectives most effectively?",
    "options": [
      "Both sides say things.",
      "While economic growth raises incomes, its distribution determines whether inequality falls.",
      "Growth is growth.",
      "There are two views."
    ],
    "correct": 1,
    "id": "ported-075",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "reading",
    "prompt": "If evidence is described as 'circumstantial', it is ___.",
    "options": [
      "direct and conclusive",
      "indirect but potentially relevant",
      "fabricated",
      "statistically perfect"
    ],
    "correct": 1,
    "id": "ported-076",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "vocabulary",
    "prompt": "Choose the closest meaning to 'tenuous'.",
    "options": [
      "weak or uncertain",
      "widely accepted",
      "highly detailed",
      "permanently fixed"
    ],
    "correct": 0,
    "id": "ported-077",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "grammar",
    "prompt": "Much as the plan ___ appealing, its feasibility remains doubtful.",
    "options": [
      "is",
      "be",
      "being",
      "has"
    ],
    "correct": 0,
    "id": "ported-078",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "writing",
    "prompt": "Which phrase best signals a qualified concession?",
    "options": [
      "Admittedly, this view has some merit; nevertheless",
      "This is false because I say so",
      "Everyone agrees that",
      "There is no other possibility"
    ],
    "correct": 0,
    "id": "ported-079",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "reading",
    "prompt": "The author calls the correlation 'suggestive rather than definitive'. What does this mean?",
    "options": [
      "It proves causation",
      "It points to a link but does not settle it",
      "It has no value",
      "It is mathematically impossible"
    ],
    "correct": 1,
    "id": "ported-080",
    "level": "C1"
  },
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "He ___ television every evening.",
    "options": [
      "watch",
      "watches",
      "watching",
      "watched"
    ],
    "correct": 1,
    "id": "ported-081",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "vocabulary",
    "prompt": "Choose the opposite of 'hot'.",
    "options": [
      "warm",
      "cold",
      "dry",
      "bright"
    ],
    "correct": 1,
    "id": "ported-082",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "reading",
    "prompt": "Mary lives in London with her family. Where does Mary live?",
    "options": [
      "Paris",
      "London",
      "Rome",
      "Madrid"
    ],
    "correct": 1,
    "id": "ported-083",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "This is ___ new notebook.",
    "options": [
      "I",
      "me",
      "my",
      "mine is"
    ],
    "correct": 2,
    "id": "ported-084",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "vocabulary",
    "prompt": "How many days are there in a week?",
    "options": [
      "Five",
      "Six",
      "Seven",
      "Eight"
    ],
    "correct": 2,
    "id": "ported-085",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "reading",
    "prompt": "Peter carries an umbrella because it is raining. What is the weather like?",
    "options": [
      "Sunny",
      "Rainy",
      "Snowy",
      "Windy"
    ],
    "correct": 1,
    "id": "ported-086",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "The lesson starts ___ eight o'clock.",
    "options": [
      "in",
      "on",
      "at",
      "from"
    ],
    "correct": 2,
    "id": "ported-087",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "vocabulary",
    "prompt": "Choose the plural of 'mouse'.",
    "options": [
      "mouses",
      "mice",
      "mousees",
      "mices"
    ],
    "correct": 1,
    "id": "ported-088",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "grammar",
    "prompt": "My brother can ___ very well.",
    "options": [
      "swims",
      "swimming",
      "swim",
      "swam"
    ],
    "correct": 2,
    "id": "ported-089",
    "level": "A1"
  },
  {
    "target": "A1",
    "skill": "reading",
    "prompt": "Anna's father is a doctor at the city hospital. Where does he work?",
    "options": [
      "At a school",
      "At a hospital",
      "At a bank",
      "At a hotel"
    ],
    "correct": 1,
    "id": "ported-090",
    "level": "A1"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "Look! The children ___ in the garden.",
    "options": [
      "play",
      "played",
      "are playing",
      "have play"
    ],
    "correct": 2,
    "id": "ported-091",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'angry'?",
    "options": [
      "tired",
      "furious",
      "quiet",
      "pleased"
    ],
    "correct": 1,
    "id": "ported-092",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "reading",
    "prompt": "The flight was delayed for two hours because of fog. Why did it leave late?",
    "options": [
      "Heavy traffic",
      "Fog",
      "A missing passenger",
      "Rain"
    ],
    "correct": 1,
    "id": "ported-093",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "This is the ___ building in our town.",
    "options": [
      "tall",
      "taller",
      "tallest",
      "most tall"
    ],
    "correct": 2,
    "id": "ported-094",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "vocabulary",
    "prompt": "You should see a dentist when you have a ___.",
    "options": [
      "toothache",
      "headlight",
      "suitcase",
      "passport"
    ],
    "correct": 0,
    "id": "ported-095",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "reading",
    "prompt": "Sam usually cycles to work, but today he took the train because his bicycle was broken. How did he travel today?",
    "options": [
      "By bicycle",
      "By train",
      "By bus",
      "On foot"
    ],
    "correct": 1,
    "id": "ported-096",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "You ___ drive so fast in the city.",
    "options": [
      "shouldn't",
      "don't have",
      "aren't",
      "couldn't to"
    ],
    "correct": 0,
    "id": "ported-097",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "vocabulary",
    "prompt": "To 'lend' something means to ___.",
    "options": [
      "give it temporarily",
      "buy it cheaply",
      "lose it",
      "repair it"
    ],
    "correct": 0,
    "id": "ported-098",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "grammar",
    "prompt": "I ___ dinner when the phone rang.",
    "options": [
      "cook",
      "was cooking",
      "have cooked",
      "am cooking"
    ],
    "correct": 1,
    "id": "ported-099",
    "level": "A2"
  },
  {
    "target": "A2",
    "skill": "reading",
    "prompt": "The library is closed on Sundays but open every other day. When is it not open?",
    "options": [
      "Monday",
      "Friday",
      "Saturday",
      "Sunday"
    ],
    "correct": 3,
    "id": "ported-100",
    "level": "A2"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "By the time we arrived, the film ___.",
    "options": [
      "starts",
      "had started",
      "has started",
      "was start"
    ],
    "correct": 1,
    "id": "ported-101",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'essential'?",
    "options": [
      "optional",
      "necessary",
      "ordinary",
      "temporary"
    ],
    "correct": 1,
    "id": "ported-102",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "reading",
    "prompt": "The company introduced flexible hours to reduce staff turnover. What was its main aim?",
    "options": [
      "To hire fewer people",
      "To keep employees",
      "To shorten lunch breaks",
      "To reduce salaries"
    ],
    "correct": 1,
    "id": "ported-103",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "She asked me where I ___ the previous weekend.",
    "options": [
      "go",
      "went",
      "had gone",
      "will go"
    ],
    "correct": 2,
    "id": "ported-104",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "vocabulary",
    "prompt": "If a product is 'out of stock', it is ___.",
    "options": [
      "discounted",
      "not currently available",
      "damaged",
      "imported"
    ],
    "correct": 1,
    "id": "ported-105",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "reading",
    "prompt": "Because the venue was smaller than expected, registration closed early. Why did registration close?",
    "options": [
      "The event was cancelled",
      "Space was limited",
      "Tickets were free",
      "The speakers withdrew"
    ],
    "correct": 1,
    "id": "ported-106",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "He isn't used to ___ up so early.",
    "options": [
      "get",
      "getting",
      "got",
      "have got"
    ],
    "correct": 1,
    "id": "ported-107",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "vocabulary",
    "prompt": "To 'turn down' an offer means to ___.",
    "options": [
      "accept it",
      "reject it",
      "improve it",
      "delay it"
    ],
    "correct": 1,
    "id": "ported-108",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "grammar",
    "prompt": "Unless you hurry, you ___ the last train.",
    "options": [
      "miss",
      "will miss",
      "would miss",
      "missed"
    ],
    "correct": 1,
    "id": "ported-109",
    "level": "B1"
  },
  {
    "target": "B1",
    "skill": "reading",
    "prompt": "The app became easier to use after feedback from older customers. What influenced the redesign?",
    "options": [
      "Advertising",
      "Customer feedback",
      "A lower budget",
      "New ownership"
    ],
    "correct": 1,
    "id": "ported-110",
    "level": "B1"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "I would rather you ___ me before making a decision.",
    "options": [
      "consult",
      "consulted",
      "will consult",
      "have consult"
    ],
    "correct": 1,
    "id": "ported-111",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'deteriorate'?",
    "options": [
      "improve",
      "worsen",
      "stabilize",
      "measure"
    ],
    "correct": 1,
    "id": "ported-112",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "reading",
    "prompt": "The policy reduced waiting times, although it did little to address staff shortages. Which conclusion is justified?",
    "options": [
      "It solved both problems",
      "It improved one issue but not the other",
      "It increased waiting times",
      "Staff numbers rose sharply"
    ],
    "correct": 1,
    "id": "ported-113",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "The manager insisted that the report ___ immediately.",
    "options": [
      "is revised",
      "be revised",
      "was revise",
      "revises"
    ],
    "correct": 1,
    "id": "ported-114",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "vocabulary",
    "prompt": "A 'negligible' difference is ___.",
    "options": [
      "very small",
      "unexpectedly large",
      "carefully measured",
      "permanent"
    ],
    "correct": 0,
    "id": "ported-115",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "reading",
    "prompt": "Although remote work widened recruitment, managers reported greater difficulty maintaining informal communication. What trade-off is described?",
    "options": [
      "Lower pay for more travel",
      "A wider talent pool but weaker informal contact",
      "More offices but fewer employees",
      "Better communication but slower hiring"
    ],
    "correct": 1,
    "id": "ported-116",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "Only after the audit ___ the scale of the problem.",
    "options": [
      "they understood",
      "did they understand",
      "they had understand",
      "were they understand"
    ],
    "correct": 1,
    "id": "ported-117",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "vocabulary",
    "prompt": "To 'allocate' resources means to ___.",
    "options": [
      "hide them",
      "distribute them for a purpose",
      "measure their age",
      "replace them entirely"
    ],
    "correct": 1,
    "id": "ported-118",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "grammar",
    "prompt": "The new system is believed ___ operating next month.",
    "options": [
      "to begin",
      "begin",
      "beginning",
      "to have begin"
    ],
    "correct": 0,
    "id": "ported-119",
    "level": "B2"
  },
  {
    "target": "B2",
    "skill": "reading",
    "prompt": "The study found an association between sleep and memory but could not establish causation. What remains unknown?",
    "options": [
      "Whether sleep and memory are linked",
      "Whether one directly causes the other",
      "How memory was measured",
      "How many people sleep"
    ],
    "correct": 1,
    "id": "ported-120",
    "level": "B2"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "Under no circumstances ___ confidential data externally.",
    "options": [
      "staff should share",
      "should staff share",
      "staff shared",
      "do staff sharing"
    ],
    "correct": 1,
    "id": "ported-121",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'perfunctory'?",
    "options": [
      "thorough",
      "superficial and routine",
      "innovative",
      "enthusiastic"
    ],
    "correct": 1,
    "id": "ported-122",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "reading",
    "prompt": "The author praises the model's predictive power while cautioning that its opacity limits accountability. What is the central tension?",
    "options": [
      "Cost versus speed",
      "Accuracy versus transparency",
      "Theory versus data volume",
      "Privacy versus ownership"
    ],
    "correct": 1,
    "id": "ported-123",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "It is imperative that every application ___ independently.",
    "options": [
      "is reviewed",
      "be reviewed",
      "was reviewing",
      "has review"
    ],
    "correct": 1,
    "id": "ported-124",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "vocabulary",
    "prompt": "A 'parsimonious' explanation is one that is ___.",
    "options": [
      "needlessly complex",
      "simple while accounting for the facts",
      "emotionally persuasive",
      "impossible to test"
    ],
    "correct": 1,
    "id": "ported-125",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "reading",
    "prompt": "By treating the absence of evidence as evidence of absence, the argument commits which error?",
    "options": [
      "It confuses missing proof with disproof",
      "It relies on too many sources",
      "It gives excessive detail",
      "It changes the definition"
    ],
    "correct": 0,
    "id": "ported-126",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "Had the warning been heeded, the disruption ___ avoided.",
    "options": [
      "will be",
      "could have been",
      "was being",
      "had"
    ],
    "correct": 1,
    "id": "ported-127",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "vocabulary",
    "prompt": "To 'circumscribe' a discussion is to ___.",
    "options": [
      "broaden it indefinitely",
      "set limits around it",
      "publish it",
      "translate it"
    ],
    "correct": 1,
    "id": "ported-128",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "grammar",
    "prompt": "Little ___ that the decision would reshape the industry.",
    "options": [
      "they knew",
      "did they know",
      "they had known",
      "were they knowing"
    ],
    "correct": 1,
    "id": "ported-129",
    "level": "C1"
  },
  {
    "target": "C1",
    "skill": "reading",
    "prompt": "The evidence is internally consistent, yet its narrow sample undermines external validity. What is the limitation?",
    "options": [
      "The findings contradict one another",
      "The findings may not generalize",
      "The sample is too expensive",
      "The analysis has no data"
    ],
    "correct": 1,
    "id": "ported-130",
    "level": "C1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "reading",
    "prompt": "If a figure 'fluctuated', it ___.",
    "options": [
      "stayed exactly the same",
      "moved up and down",
      "fell to zero",
      "was not measured"
    ],
    "correct": 1,
    "id": "ported-131",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "writing",
    "prompt": "Which sentence describes a trend accurately?",
    "options": [
      "Sales increase yesterday.",
      "Sales increased steadily between 2019 and 2021.",
      "Sales are very nice.",
      "Sales had increase."
    ],
    "correct": 1,
    "id": "ported-132",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "vocabulary",
    "prompt": "Choose the best academic verb: The survey ___ that most residents support the plan.",
    "options": [
      "does",
      "indicates",
      "tells",
      "speaks"
    ],
    "correct": 1,
    "id": "ported-133",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "grammar",
    "prompt": "There ___ a sharp decline in 2020.",
    "options": [
      "were",
      "was",
      "have",
      "be"
    ],
    "correct": 1,
    "id": "ported-134",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "reading",
    "prompt": "The word 'approximately' means ___.",
    "options": [
      "exactly",
      "about",
      "rarely",
      "immediately"
    ],
    "correct": 1,
    "id": "ported-135",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "writing",
    "prompt": "Which connector introduces a result?",
    "options": [
      "Although",
      "Consequently",
      "Meanwhile",
      "For instance"
    ],
    "correct": 1,
    "id": "ported-136",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "vocabulary",
    "prompt": "Choose the best collocation.",
    "options": [
      "heavy traffic",
      "strong traffic",
      "large traffic",
      "hard traffic"
    ],
    "correct": 0,
    "id": "ported-137",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "grammar",
    "prompt": "The percentage of users ___ from 20% to 35%.",
    "options": [
      "rise",
      "rose",
      "rising",
      "has rose"
    ],
    "correct": 1,
    "id": "ported-138",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "reading",
    "prompt": "If one category accounted for half of the total, it represented ___.",
    "options": [
      "10%",
      "25%",
      "50%",
      "75%"
    ],
    "correct": 2,
    "id": "ported-139",
    "level": "B1"
  },
  {
    "target": "IELTS 5.5",
    "skill": "writing",
    "prompt": "Which is an appropriate conclusion opener?",
    "options": [
      "To sum up",
      "Once upon a time",
      "Guess what",
      "At the left side"
    ],
    "correct": 0,
    "id": "ported-140",
    "level": "B1"
  },
  {
    "target": "IELTS 6.5",
    "skill": "reading",
    "prompt": "A claim described as 'plausible' is ___.",
    "options": [
      "certainly false",
      "reasonably believable",
      "fully proven",
      "irrelevant"
    ],
    "correct": 1,
    "id": "ported-141",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "writing",
    "prompt": "Which sentence has the clearest cause-and-effect relationship?",
    "options": [
      "Traffic rose and cities exist.",
      "Because car ownership increased, congestion became more severe.",
      "Cars, roads, and people.",
      "Congestion is a word."
    ],
    "correct": 1,
    "id": "ported-142",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "vocabulary",
    "prompt": "Choose the most appropriate academic verb: The data ___ a gradual recovery.",
    "options": [
      "demonstrate",
      "chat",
      "perform",
      "invent"
    ],
    "correct": 0,
    "id": "ported-143",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "grammar",
    "prompt": "Having ___ the evidence, the committee postponed its decision.",
    "options": [
      "review",
      "reviewed",
      "reviewing",
      "reviews"
    ],
    "correct": 1,
    "id": "ported-144",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "reading",
    "prompt": "If two explanations are 'not mutually exclusive', they ___.",
    "options": [
      "cannot both be true",
      "can both be true",
      "are identical",
      "lack any evidence"
    ],
    "correct": 1,
    "id": "ported-145",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "writing",
    "prompt": "Which sentence uses cautious academic language?",
    "options": [
      "This definitely causes all crime.",
      "This factor may contribute to higher crime rates.",
      "Everyone knows the cause.",
      "There can be no doubt."
    ],
    "correct": 1,
    "id": "ported-146",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "vocabulary",
    "prompt": "A 'disparity' is a ___.",
    "options": [
      "similarity",
      "difference or inequality",
      "prediction",
      "temporary solution"
    ],
    "correct": 1,
    "id": "ported-147",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "grammar",
    "prompt": "The results were more varied than researchers ___.",
    "options": [
      "anticipate",
      "had anticipated",
      "anticipating",
      "have anticipate"
    ],
    "correct": 1,
    "id": "ported-148",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "reading",
    "prompt": "When an author 'qualifies' a statement, the author ___.",
    "options": [
      "makes it more absolute",
      "adds limits or conditions",
      "repeats it word for word",
      "removes all evidence"
    ],
    "correct": 1,
    "id": "ported-149",
    "level": "B2"
  },
  {
    "target": "IELTS 6.5",
    "skill": "writing",
    "prompt": "Which sentence best integrates an example?",
    "options": [
      "For example, Copenhagen expanded cycle lanes, reducing short car journeys.",
      "Example is Copenhagen.",
      "There is an example.",
      "Examples are good."
    ],
    "correct": 0,
    "id": "ported-150",
    "level": "B2"
  },
  {
    "target": "IELTS 7.5",
    "skill": "reading",
    "prompt": "An argument described as 'reductionist' ___.",
    "options": [
      "accounts for every interaction",
      "oversimplifies a complex issue",
      "uses no conclusion",
      "contains only statistics"
    ],
    "correct": 1,
    "id": "ported-151",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "writing",
    "prompt": "Which sentence most effectively evaluates evidence?",
    "options": [
      "The study is good.",
      "Although the sample is large, self-reporting may have inflated the observed effect.",
      "The evidence says something.",
      "Studies are always correct."
    ],
    "correct": 1,
    "id": "ported-152",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "vocabulary",
    "prompt": "Which word is closest to 'intractable'?",
    "options": [
      "easy to resolve",
      "difficult to manage or solve",
      "recently discovered",
      "widely celebrated"
    ],
    "correct": 1,
    "id": "ported-153",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "grammar",
    "prompt": "Were it not for the methodological flaw, the findings ___ more persuasive.",
    "options": [
      "will be",
      "would be",
      "are",
      "have been"
    ],
    "correct": 1,
    "id": "ported-154",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "reading",
    "prompt": "If an author challenges the premise rather than the conclusion, the author questions ___.",
    "options": [
      "the argument's starting assumption",
      "its final punctuation",
      "the length of the article",
      "the author's profession"
    ],
    "correct": 0,
    "id": "ported-155",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "writing",
    "prompt": "Which transition signals a refinement of the previous claim?",
    "options": [
      "More precisely",
      "On Tuesday",
      "As everyone knows",
      "Without question"
    ],
    "correct": 0,
    "id": "ported-156",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "vocabulary",
    "prompt": "To 'obfuscate' an issue is to ___.",
    "options": [
      "make it clearer",
      "make it confusing",
      "measure it accurately",
      "solve it permanently"
    ],
    "correct": 1,
    "id": "ported-157",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "grammar",
    "prompt": "Not only ___ the initial target, but it also exceeded the revised forecast.",
    "options": [
      "the project met",
      "did the project meet",
      "met the project",
      "the project did met"
    ],
    "correct": 1,
    "id": "ported-158",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "reading",
    "prompt": "A finding with 'limited explanatory power' ___.",
    "options": [
      "describes every causal mechanism",
      "accounts for only part of the phenomenon",
      "has no numerical value",
      "cannot be reported"
    ],
    "correct": 1,
    "id": "ported-159",
    "level": "C1"
  },
  {
    "target": "IELTS 7.5",
    "skill": "writing",
    "prompt": "Which conclusion avoids overgeneralization?",
    "options": [
      "This policy will work everywhere.",
      "The evidence suggests the policy may be effective in comparable urban settings.",
      "All governments must agree.",
      "The debate is permanently settled."
    ],
    "correct": 1,
    "id": "ported-160",
    "level": "C1"
  },
  {
    "id": "advanced-1",
    "target": "C2",
    "level": "C2",
    "skill": "grammar",
    "prompt": "Had the implications been fully understood, the policy ___ adopted.",
    "options": [
      "would not have been",
      "would not be",
      "had not been",
      "will not have been"
    ],
    "correct": 0
  },
  {
    "id": "advanced-2",
    "target": "C2",
    "level": "C2",
    "skill": "vocabulary",
    "prompt": "A 'specious' argument appears ___.",
    "options": [
      "convincing but is unsound",
      "brief and accurate",
      "unusually complicated",
      "entirely unrelated"
    ],
    "correct": 0
  },
  {
    "id": "advanced-3",
    "target": "C2",
    "level": "C2",
    "skill": "reading",
    "prompt": "The review calls the findings 'robust but not immune to confounding'. What is the most accurate interpretation?",
    "options": [
      "The results are credible, though alternative explanations remain possible.",
      "The results prove causation.",
      "All possible biases have been removed.",
      "The research should be disregarded entirely."
    ],
    "correct": 0
  },
  {
    "id": "advanced-4",
    "target": "C2",
    "level": "C2",
    "skill": "grammar",
    "prompt": "Such ___ the complexity of the issue that no single remedy sufficed.",
    "options": [
      "was",
      "did",
      "had",
      "being"
    ],
    "correct": 0
  },
  {
    "id": "advanced-5",
    "target": "C2",
    "level": "C2",
    "skill": "vocabulary",
    "prompt": "Which word best replaces 'reluctant to commit to a position'?",
    "options": [
      "noncommittal",
      "intransigent",
      "unequivocal",
      "vociferous"
    ],
    "correct": 0
  },
  {
    "id": "advanced-6",
    "target": "C2",
    "level": "C2",
    "skill": "reading",
    "prompt": "'The exception does not invalidate the model; it circumscribes its domain.' The author argues that the exception ___.",
    "options": [
      "limits where the model applies",
      "makes the model meaningless",
      "proves the model universally true",
      "changes its mathematical notation only"
    ],
    "correct": 0
  },
  {
    "id": "advanced-7",
    "target": "C2",
    "level": "C2",
    "skill": "grammar",
    "prompt": "He spoke as though he ___ privy to the negotiations all along.",
    "options": [
      "had been",
      "has been",
      "would be",
      "is being"
    ],
    "correct": 0
  },
  {
    "id": "advanced-8",
    "target": "C2",
    "level": "C2",
    "skill": "vocabulary",
    "prompt": "A 'salient' feature is ___.",
    "options": [
      "particularly noticeable or important",
      "concealed on purpose",
      "recently removed",
      "impossible to measure"
    ],
    "correct": 0
  },
  {
    "id": "advanced-9",
    "target": "C2",
    "level": "C2",
    "skill": "reading",
    "prompt": "A critic describes an account as 'selective rather than demonstrably false'. What is the objection?",
    "options": [
      "Relevant evidence has been omitted.",
      "Every claim is fabricated.",
      "The account is too comprehensive.",
      "The claims cannot be understood."
    ],
    "correct": 0
  },
  {
    "id": "advanced-10",
    "target": "C2",
    "level": "C2",
    "skill": "grammar",
    "prompt": "Little ___ that the concession would become a precedent.",
    "options": [
      "did they suspect",
      "they suspected",
      "had they suspect",
      "they did suspected"
    ],
    "correct": 0
  },
  {
    "id": "advanced-11",
    "target": "C2",
    "level": "C2",
    "skill": "vocabulary",
    "prompt": "To 'obviate' a requirement means to ___.",
    "options": [
      "remove the need for it",
      "explain it more clearly",
      "postpone fulfilling it",
      "make it more demanding"
    ],
    "correct": 0
  },
  {
    "id": "advanced-12",
    "target": "C2",
    "level": "C2",
    "skill": "reading",
    "prompt": "'Correlation warrants investigation, not attribution.' What is cautioned against?",
    "options": [
      "Assigning causation solely from an observed relationship.",
      "Collecting more evidence.",
      "Reporting statistical associations.",
      "Comparing alternative hypotheses."
    ],
    "correct": 0
  },
  {
    "id": "advanced-13",
    "target": "C2",
    "level": "C2",
    "skill": "grammar",
    "prompt": "The decision was deferred lest it ___ construed as an endorsement.",
    "options": [
      "be",
      "is",
      "was",
      "has been"
    ],
    "correct": 0
  },
  {
    "id": "advanced-14",
    "target": "C2",
    "level": "C2",
    "skill": "vocabulary",
    "prompt": "A 'qualified endorsement' expresses ___.",
    "options": [
      "support subject to reservations",
      "complete rejection",
      "support based on a certificate",
      "unconditional approval"
    ],
    "correct": 0
  },
  {
    "id": "advanced-15",
    "target": "C2",
    "level": "C2",
    "skill": "reading",
    "prompt": "A policy's effectiveness is 'contingent on institutional capacity'. Its success ___.",
    "options": [
      "depends on the institutions' ability to implement it",
      "is guaranteed by its wording",
      "does not depend on implementation",
      "can never be assessed"
    ],
    "correct": 0
  },
  {
    "id": "advanced-16",
    "target": "C2",
    "level": "C2",
    "skill": "grammar",
    "prompt": "Were it not for the archival record, their contribution ___ largely unknown today.",
    "options": [
      "would remain",
      "would have remained",
      "will remain",
      "had remained"
    ],
    "correct": 0
  },
  {
    "id": "advanced-17",
    "target": "C2",
    "level": "C2",
    "skill": "vocabulary",
    "prompt": "A 'parsimonious' explanation uses ___.",
    "options": [
      "few assumptions while explaining the evidence",
      "as many variables as possible",
      "only financial evidence",
      "ambiguous terminology"
    ],
    "correct": 0
  },
  {
    "id": "advanced-18",
    "target": "C2",
    "level": "C2",
    "skill": "reading",
    "prompt": "'The conclusion is defensible, albeit on narrower grounds than the authors suggest.' The reviewer ___.",
    "options": [
      "accepts the conclusion but limits its justification",
      "rejects both the conclusion and its justification",
      "endorses all of the authors' claims",
      "finds the wording too narrow to interpret"
    ],
    "correct": 0
  },
  {
    "id": "advanced-19",
    "target": "C2",
    "level": "C2",
    "skill": "grammar",
    "prompt": "Not for a moment ___ that the results were definitive.",
    "options": [
      "did she claim",
      "she did claim",
      "claimed she did",
      "she had claim"
    ],
    "correct": 0
  },
  {
    "id": "advanced-20",
    "target": "C2",
    "level": "C2",
    "skill": "vocabulary",
    "prompt": "Which word describes claims that cannot both be true?",
    "options": [
      "mutually incompatible",
      "equally plausible",
      "independently verified",
      "jointly necessary"
    ],
    "correct": 0
  }
];

