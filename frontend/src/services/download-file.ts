let androidExport: MessagePort | undefined

if (navigator.userAgent.includes('TradeMiladAndroid/1')) {
  window.addEventListener('message', event => {
    if (event.source === null && event.data === 'trade-milad:export' && event.ports.length === 1) {
      androidExport = event.ports[0]
    }
  })
}

export function downloadFile(blob: Blob, name: string): boolean {
  const android = androidExport
  if (android) {
    const maximumSize = 16 * 1024 * 1024
    if (blob.size > maximumSize) {
      window.alert('حجم فایل برای ذخیره بیش از حد مجاز است.')
      return false
    }
    const reader = new FileReader()
    reader.onload = () => {
      const data = String(reader.result)
      const contents = data.slice(data.indexOf(',') + 1)
      android.postMessage(JSON.stringify({ name, contents }))
    }
    reader.onerror = () => window.alert('آماده‌سازی فایل برای ذخیره ناموفق بود.')
    reader.readAsDataURL(blob)
    return false
  }

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
