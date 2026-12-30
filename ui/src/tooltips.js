import { useEffect } from 'react'

// Hover guidance for controls. Existing `title` attributes are the source of
// truth; we move them to `data-hint` once so the browser's native tooltip does
// not appear on top of ours. This also lets the per-browser setting turn all
// guidance off without leaving native titles behind.
const TARGET = [
  '[data-hint]',
  'button',
  'summary',
  'a[href]',
  'input',
  'select',
  'textarea',
  '[role="button"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="option"]',
].join(',')

function absorb(element) {
  const title = element.getAttribute?.('title')
  if (title && title.trim()) element.setAttribute('data-hint', title)
  if (title !== null) element.removeAttribute('title')
}

function absorbTree(root) {
  if (!root || root.nodeType !== 1) return
  absorb(root)
  root.querySelectorAll?.('[title]').forEach(absorb)
}

function hintText(element) {
  let text = (element.getAttribute('data-hint') || element.getAttribute('aria-label') || '').trim()
  if (!text && element.matches('button, summary, a[href], [role="button"]')) {
    text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim()
  }
  return text.slice(0, 600)
}

export function useTooltips(enabled) {
  useEffect(() => {
    const tooltip = document.createElement('div')
    tooltip.id = 'site-tooltip'
    tooltip.className = 'site-tooltip'
    tooltip.setAttribute('role', 'tooltip')
    tooltip.hidden = true
    document.body.append(tooltip)

    let target = null,
      timer = null
    const hide = () => {
      clearTimeout(timer)
      timer = null
      target = null
      tooltip.hidden = true
    }
    const hover = () => {
      const query = window.matchMedia?.('(hover: hover) and (pointer: fine)')
      return query ? query.matches : true
    }
    const show = (element) => {
      const text = hintText(element)
      if (!text || !element.isConnected) return
      tooltip.textContent = text
      tooltip.hidden = false
      const box = element.getBoundingClientRect()
      const width = tooltip.offsetWidth
      const height = tooltip.offsetHeight
      const x = box.left + (box.width - width) / 2
      const above = box.bottom + height + 16 > window.innerHeight
      tooltip.style.left = Math.max(9, Math.min(window.innerWidth - width - 9, x)) + 'px'
      tooltip.style.top =
        Math.max(9, Math.min(window.innerHeight - height - 9, above ? box.top - height - 9 : box.bottom + 9)) +
        'px'
    }
    const enter = (event) => {
      if (!enabled || !hover() || (event.pointerType && event.pointerType !== 'mouse')) {
        hide()
        return
      }
      const element = event.target.closest?.(TARGET)
      if (!element || !element.getClientRects().length) {
        hide()
        return
      }
      if (element === target) return
      hide()
      target = element
      timer = setTimeout(() => {
        if (target === element && element.isConnected) show(element)
      }, 450)
    }
    const leave = (event) => {
      if (target && event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
      hide()
    }

    absorbTree(document.body)
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') absorb(record.target)
        else for (const node of record.addedNodes) if (node.nodeType === 1) absorbTree(node)
      }
    })
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['title'],
    })

    if (enabled) {
      document.addEventListener('pointerover', enter)
      document.addEventListener('pointerout', leave)
      document.addEventListener('pointerdown', hide, true)
      document.addEventListener('scroll', hide, true)
      window.addEventListener('resize', hide)
      window.addEventListener('blur', hide)
    }
    return () => {
      observer.disconnect()
      if (enabled) {
        document.removeEventListener('pointerover', enter)
        document.removeEventListener('pointerout', leave)
        document.removeEventListener('pointerdown', hide, true)
        document.removeEventListener('scroll', hide, true)
        window.removeEventListener('resize', hide)
        window.removeEventListener('blur', hide)
      }
      hide()
      tooltip.remove()
    }
  }, [enabled])
}
