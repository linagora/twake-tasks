import type {
  BOARD_PRESETS,
  SECTION_CATEGORIES
} from '@twake-tasks/api-contract'
import type { Language } from './mailLayout.ts'

export type Preset = (typeof BOARD_PRESETS)[number]

interface PresetSection {
  category: (typeof SECTION_CATEGORIES)[number]
  names: Record<Language, string>
}

const BACKLOG: PresetSection = {
  category: 'backlog',
  names: {
    en: 'Backlog',
    fr: 'Backlog',
    de: 'Backlog',
    it: 'Backlog',
    es: 'Backlog',
    ru: 'Бэклог',
    vi: 'Tồn đọng'
  }
}

const TO_DO: PresetSection = {
  category: 'unstarted',
  names: {
    en: 'To do',
    fr: 'À faire',
    de: 'Zu erledigen',
    it: 'Da fare',
    es: 'Por hacer',
    ru: 'К выполнению',
    vi: 'Cần làm'
  }
}

const IN_PROGRESS: PresetSection = {
  category: 'started',
  names: {
    en: 'In progress',
    fr: 'En cours',
    de: 'In Arbeit',
    it: 'In corso',
    es: 'En curso',
    ru: 'В работе',
    vi: 'Đang làm'
  }
}

const REVIEW: PresetSection = {
  category: 'started',
  names: {
    en: 'Review',
    fr: 'En revue',
    de: 'In Prüfung',
    it: 'In revisione',
    es: 'En revisión',
    ru: 'На проверке',
    vi: 'Đang duyệt'
  }
}

const DONE: PresetSection = {
  category: 'completed',
  names: {
    en: 'Done',
    fr: 'Terminé',
    de: 'Erledigt',
    it: 'Fatto',
    es: 'Hecho',
    ru: 'Готово',
    vi: 'Hoàn thành'
  }
}

const PLANNING: PresetSection = {
  category: 'unstarted',
  names: {
    en: 'Planning',
    fr: 'Planification',
    de: 'Planung',
    it: 'Pianificazione',
    es: 'Planificación',
    ru: 'Планирование',
    vi: 'Lên kế hoạch'
  }
}

const BUILDING: PresetSection = {
  category: 'started',
  names: {
    en: 'Building',
    fr: 'En réalisation',
    de: 'In Umsetzung',
    it: 'In realizzazione',
    es: 'En desarrollo',
    ru: 'В разработке',
    vi: 'Đang xây dựng'
  }
}

const READY: PresetSection = {
  category: 'started',
  names: {
    en: 'Ready',
    fr: 'Prêt',
    de: 'Bereit',
    it: 'Pronto',
    es: 'Listo',
    ru: 'Готово к запуску',
    vi: 'Sẵn sàng'
  }
}

const LAUNCHED: PresetSection = {
  category: 'completed',
  names: {
    en: 'Launched',
    fr: 'Lancé',
    de: 'Gestartet',
    it: 'Lanciato',
    es: 'Lanzado',
    ru: 'Запущено',
    vi: 'Đã ra mắt'
  }
}

export const PRESET_SECTIONS: Record<Preset, readonly PresetSection[]> = {
  empty: [],
  kanban: [TO_DO, IN_PROGRESS, DONE],
  sprint: [BACKLOG, TO_DO, IN_PROGRESS, REVIEW, DONE],
  launch: [PLANNING, BUILDING, READY, LAUNCHED]
}
