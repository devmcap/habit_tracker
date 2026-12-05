// Every user-facing string of the welcome flow and of the country / language / goals
// fields (also used in Settings), kept in one module so it can be translated.
// Language names are not here: each one is shown in its own language (see options.ts).

import type { Goal } from '../api'

export const welcomeStrings = {
  progress: (step: number, total: number) => `Step ${step} of ${total}`,
  back: 'Back',
  next: 'Next',
  skip: 'Skip',
  finish: 'Finish',
  finishing: 'Setting up…',
  required: 'required',
  requiredNote: 'Fields marked * are required.',

  language: {
    title: 'Pick your language',
    lead: 'You can change it later in Settings.',
    label: 'Language',
  },

  name: {
    title: 'What should we call you?',
    lead: 'This is how your name appears in the app.',
    label: 'Your name',
    errorEmpty: 'Tell us what to call you.',
  },

  country: {
    title: 'Where are you from?',
    lead: 'Optional. It helps us suggest sensible defaults.',
    label: 'Country',
    search: 'Search countries',
    searchPlaceholder: 'Type a country or code',
    noMatch: 'No country matches that search.',
    selected: 'Selected',
    none: 'None selected',
    clear: 'Clear',
    timezoneLabel: 'Timezone',
    timezoneHint: 'Decides when your day starts and ends.',
    timezoneDevice: 'From this device',
  },

  goals: {
    title: 'What will you use it for?',
    lead: 'Pick as many as you like. We’ll suggest a few habits to start with.',
    label: 'Goals',
  },

  habits: {
    title: 'Start with a few habits',
    lead: 'Small ones stick. Keep the ones you like, untick the rest. You can edit them any time.',
    label: 'Starter habits',
    none: 'No suggestions for these goals. You can add your own habits from the Habits tab.',
    count: (n: number) => (n === 1 ? '1 habit selected' : `${n} habits selected`),
  },

  done: {
    title: (name: string) => `You’re all set, ${name}.`,
    lead: 'Your list for today is waiting. Tick things off and watch the tally grow.',
    habitsCreated: (n: number) => (n === 1 ? 'We added 1 habit to get you going.' : `We added ${n} habits to get you going.`),
    noHabits: 'Add your first habit from the Habits tab whenever you’re ready.',
    cta: 'Go to Today',
  },

  settings: {
    title: 'Language and region',
    description: 'Your language, country and what you use the app for.',
    languageLabel: 'Language',
    languageDevice: 'Same as this device',
    countryLabel: 'Country',
    goalsLabel: 'What you use it for',
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved',
  },

  goalLabels: {
    health: { label: 'Health', hint: 'Sleep, water, eating well' },
    fitness: { label: 'Fitness', hint: 'Move, train, stretch' },
    productivity: { label: 'Productivity', hint: 'Plan and focus' },
    learning: { label: 'Learning', hint: 'Read, study, practise' },
    mindfulness: { label: 'Mindfulness', hint: 'Calm and reflection' },
    finances: { label: 'Finances', hint: 'Spending and saving' },
    relationships: { label: 'Relationships', hint: 'Friends and family' },
    other: { label: 'Something else', hint: 'Your own thing' },
  } satisfies Record<Goal, { label: string; hint: string }>,

  /** Names of the suggested starter habits, by id (see STARTER_HABITS in options.ts). */
  starterHabits: {
    water: 'Drink a glass of water on waking',
    sleep: 'In bed by 23:00',
    walk: 'Go for a 20-minute walk',
    workout: 'Work out',
    plan: 'Plan tomorrow in 5 minutes',
    deepWork: 'One hour of focused work',
    read: 'Read 10 pages',
    language: 'Practise a language for 15 minutes',
    meditate: 'Meditate for 5 minutes',
    journal: 'Write three lines in a journal',
    spending: 'Note down today’s spending',
    budget: 'Review the weekly budget',
    message: 'Message a friend or family member',
    call: 'Call someone you care about',
  },
}

export type StarterHabitId = keyof typeof welcomeStrings.starterHabits
