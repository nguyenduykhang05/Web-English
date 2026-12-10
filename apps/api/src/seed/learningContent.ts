import { readFile } from 'node:fs/promises';
import { Types } from 'mongoose';
import { VocabDeck, type IVocabDeck } from '../modules/practice/models/vocabDeck.model.js';
import { VocabCard, type IVocabCard } from '../modules/practice/models/vocabCard.model.js';
import { IpaSymbol, type IIpaSymbol } from '../modules/practice/models/ipaSymbol.model.js';
import {
  PracticeMediaLesson,
  type IPracticeMediaLesson,
} from '../modules/practice/models/practiceMediaLesson.model.js';

type DeckContent = Pick<
  IVocabDeck,
  | 'slug'
  | 'title'
  | 'titleVi'
  | 'description'
  | 'category'
  | 'cefrLevel'
  | 'goalType'
  | 'sourceName'
  | 'sourceUrl'
>;
type CardContent = Pick<
  IVocabCard,
  | 'term'
  | 'ipa'
  | 'partOfSpeech'
  | 'meaningVi'
  | 'definitionEn'
  | 'exampleEn'
  | 'audioUrl'
  | 'contextNote'
  | 'cefrLevel'
> & { deckSlug: string };
type IpaContent = Omit<IIpaSymbol, keyof import('mongoose').Document>;
type MediaContent = Pick<
  IPracticeMediaLesson,
  | 'slug'
  | 'title'
  | 'titleVi'
  | 'topic'
  | 'cefrLevel'
  | 'goalType'
  | 'durationSec'
  | 'mediaType'
  | 'mediaUrl'
  | 'youtubeId'
  | 'sourceName'
  | 'sourceUrl'
  | 'licenseNote'
  | 'segments'
  | 'studyGuide'
>;

async function content<T>(filename: string): Promise<T> {
  return JSON.parse(await readFile(new URL('./data/' + filename, import.meta.url), 'utf8')) as T;
}

// Curriculum is maintained separately from demo accounts, attendance and assessment records.
export async function restoreLearningContent({ refresh = false }: { refresh?: boolean } = {}) {
  const [vocabulary, ipa, media] = await Promise.all([
    content<{ decks: DeckContent[]; cards: CardContent[] }>('openVocabDecks.json'),
    content<IpaContent[]>('openIpaChart.json'),
    content<MediaContent[]>('openMediaLessons.json'),
  ]);
  const slugs = new Set(vocabulary.decks.map((deck) => deck.slug));
  if (
    slugs.size !== vocabulary.decks.length ||
    vocabulary.cards.some((card) => !slugs.has(card.deckSlug))
  ) {
    throw new Error('Learning content has duplicate decks or unassigned cards');
  }
  const cardKeys = vocabulary.cards.map((card) => card.deckSlug + ':' + card.term.toLowerCase());
  if (new Set(cardKeys).size !== cardKeys.length)
    throw new Error('Learning content has duplicate vocabulary');
  const validationDeckId = new Types.ObjectId();
  await Promise.all([
    ...vocabulary.decks.map((deck) => new VocabDeck({ ...deck, isSystem: true }).validate()),
    ...vocabulary.cards.map((card) =>
      new VocabCard({ ...card, deckId: validationDeckId }).validate(),
    ),
    ...ipa.map((symbol) => new IpaSymbol(symbol).validate()),
    ...media.map((lesson) => new PracticeMediaLesson({ ...lesson, isSystem: true }).validate()),
  ]);
  for (const deck of vocabulary.decks) {
    const existing = await VocabDeck.findOne({ slug: deck.slug }).lean();
    if (existing && (!existing.isSystem || existing.ownerStudentId))
      throw new Error('Curriculum slug belongs to a private vocabulary deck');
    const fields = { ...deck, isSystem: true };
    const saved = await VocabDeck.findOneAndUpdate(
      { slug: deck.slug },
      refresh ? { $set: fields } : { $setOnInsert: fields },
      { upsert: true, new: true, runValidators: true },
    );
    for (const { deckSlug: _slug, ...card } of vocabulary.cards.filter(
      (item) => item.deckSlug === deck.slug,
    )) {
      const fields = { ...card, deckId: saved._id };
      await VocabCard.updateOne(
        { deckId: saved._id, term: card.term },
        refresh
          ? { $set: fields, ...(!card.audioUrl ? { $unset: { audioUrl: '' } } : {}) }
          : { $setOnInsert: fields },
        { upsert: true, runValidators: true },
      );
    }
    await VocabDeck.updateOne(
      { _id: saved._id },
      { $set: { cardsCount: await VocabCard.countDocuments({ deckId: saved._id }) } },
    );
  }
  for (const symbol of ipa) {
    await IpaSymbol.updateOne(
      { number: symbol.number },
      refresh ? { $set: symbol } : { $setOnInsert: symbol },
      { upsert: true, runValidators: true },
    );
  }
  for (const lesson of media) {
    const existing = await PracticeMediaLesson.findOne({ slug: lesson.slug }).lean();
    if (existing && (existing.isSystem === false || existing.ownerUserId))
      throw new Error('Curriculum slug belongs to a private media lesson');
    const fields = { ...lesson, isSystem: true, isPublished: true };
    const unset = {
      ...(!lesson.mediaUrl ? { mediaUrl: '' } : {}),
      ...(!lesson.youtubeId ? { youtubeId: '' } : {}),
    };
    await PracticeMediaLesson.updateOne(
      { slug: lesson.slug },
      refresh
        ? { $set: fields, ...(Object.keys(unset).length ? { $unset: unset } : {}) }
        : existing && existing.isSystem == null
          ? { $set: { isSystem: true } }
          : { $setOnInsert: fields },
      { upsert: true, runValidators: true },
    );
  }
  return {
    decks: vocabulary.decks.length,
    cards: vocabulary.cards.length,
    ipa: ipa.length,
    lessons: media.length,
  };
}
