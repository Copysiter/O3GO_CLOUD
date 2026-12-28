import {
  Activity,
  Archive,
  ArrowLeft,
  Box,
  ChevronDown,
  Clock,
  Folder,
  Globe,
  Home,
  Keyboard,
  Link,
  Lock,
  MousePointerClick,
  Play,
  Power,
  RotateCcw,
  RotateCw,
  Shield,
  Tag,
  Trash2,
  Undo2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { Checkbox } from './ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
} from './ui/dropdown'

const sections = [
  [
    'Организация',
    [
      [
        'settings',
        'meta',
        Folder,
        'Изменить группу',
        'Назначить группу или убрать телефоны из текущих групп',
      ],
      ['settings', 'add_tag', Tag, 'Добавить метку', 'Добавить метку, сохранив остальные метки'],
      ['settings', 'idle', Clock, 'Автовыключение', 'Выбрать время простоя до отключения'],
      ['apps', 'install', Box, 'Установить APK', 'Установить сборку из библиотеки на телефоны в сети'],
    ],
  ],
  [
    'Подключение',
    [
      ['proxy', 'check', Activity, 'Проверить прокси', 'Проверить внешний IP каждого телефона'],
      ['proxy', 'pool', Globe, 'Назначить прокси', 'Раздать свободные адреса или назначить один всем'],
      ['proxy', 'country', Globe, 'Сменить страну', 'Выбрать страну для совместимых прокси'],
      ['settings', 'network', Wifi, 'Условия сети', 'Ограничить скорость или имитировать потерю связи'],
      ['proxy', 'direct', WifiOff, 'Отключить прокси', 'Разрешить выход с адреса сервера'],
    ],
  ],
  [
    'Управление экраном',
    [
      ['control', 'url', Link, 'Открыть ссылку', 'Открыть страницу в браузере Android'],
      ['control', 'text', Keyboard, 'Ввести текст', 'Передать строку в активное поле'],
      [
        'control',
        'tap_text',
        MousePointerClick,
        'Нажать по тексту',
        'Найти элемент с указанной надписью и нажать его',
      ],
      ['control', 'home', Home, 'Домой', 'Вернуться на главный экран Android'],
      ['control', 'back', ArrowLeft, 'Назад', 'Вернуться на предыдущий экран'],
    ],
  ],
  [
    'Устройства',
    [
      ['settings', 'accessibility', Shield, 'Спец. возможности', 'Настроить службу выбранного приложения'],
      ['settings', 'normal', Undo2, 'Обычные условия', 'Снять тестовые ограничения'],
      ['control', 'restart', RotateCw, 'Перезапустить', 'Перезапустить выбранные телефоны'],
      ['delete', 'reset', RotateCcw, 'Сбросить данные', 'Стереть данные с сохранением конфигурации'],
      [
        'delete',
        'delete',
        Trash2,
        'Удалить телефоны',
        'Удалить устройства вместе с данными после подтверждения',
      ],
    ],
  ],
]

export function SelectAll({ available, chosen, setNames }) {
  const all = available.length > 0 && chosen.length === available.length
  return (
    <Checkbox
      aria-label="Выбрать все"
      title="Выбрать все доступные телефоны на экране"
      disabled={!available.length}
      checked={all || (!!chosen.length && 'indeterminate')}
      onCheckedChange={(v) => setNames(v ? available.map((p) => p.name) : [])}
    />
  )
}

export function Bulk({ actions, grid, chosen, available, clear }) {
  const { can, power, form, setNames } = actions
  function toggle(on) {
    power(chosen, on)
    clear()
  }
  return (
    <div className="bulk" role="group" aria-label="Действия с выбранными телефонами">
      {grid && <SelectAll {...{ available, chosen, setNames }} />}
      <strong aria-live="polite">Выбрано {chosen.length}</strong>
      <span className="sep" aria-hidden />
      {!chosen.length ? (
        <span>Отметьте телефоны</span>
      ) : (
        <>
          {can('control') && (
            <>
              <button
                aria-label="Включить выбранные"
                title="Включить выбранные телефоны"
                onClick={() => toggle(true)}
              >
                <Play />
                <span>Включить</span>
              </button>
              <button
                aria-label="Выключить выбранные"
                title="Выключить выбранные телефоны"
                onClick={() => toggle(false)}
              >
                <Power />
                <span>Выключить</span>
              </button>
            </>
          )}
          {can('archive') && (
            <button
              aria-label="Перенести выбранные в архив"
              title="Перенести выбранные в архив"
              onClick={() => form('archive', chosen)}
            >
              <Archive />
              <span>В архив</span>
            </button>
          )}
          {sections.some(([, items]) => items.some(([perm]) => can(perm))) && (
            <DropdownMenu>
              <DropdownMenuTrigger title="Дополнительные групповые действия">
                Ещё
                <ChevronDown />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="batch-menu"
                aria-label="Групповые команды"
                side="top"
                align="end"
                sideOffset={18}
                collisionPadding={12}
              >
                {sections.map(([heading, items]) => (
                  <DropdownMenuGroup key={heading} aria-label={heading}>
                    <h3>{heading}</h3>
                    {items.map(([perm, id, Icon, title, help]) => (
                      <DropdownMenuItem
                        key={id}
                        disabled={!can(perm)}
                        title={can(perm) ? help : 'У вашей роли нет прав на эту операцию'}
                        variant={['reset', 'delete'].includes(id) ? 'destructive' : 'default'}
                        onSelect={() => form('batch', chosen, { id, title, help })}
                      >
                        {can(perm) ? <Icon /> : <Lock />}
                        {title}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
      <button aria-label="Снять выделение" title="Снять выделение" onClick={clear}>
        <X />
      </button>
    </div>
  )
}
