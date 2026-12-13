import { isAbsolute, sep } from "node:path"

const device = /^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³]|conin\$|conout\$) *(?:\.|$)/iu
export const windowsName = (part: string) =>
  !device.test(part) && !/[. ]$/u.test(part) && !/[<>:"|?*]/u.test(part)

export const localPath = (path: string) =>
  isAbsolute(path) &&
  !/^[\\/]{2}|\p{Cc}/u.test(path) &&
  !path.split(/[\\/]/u).includes("..") &&
  (sep !== "\\" ||
    (/^[A-Za-z]:[\\/]/u.test(path) && path.slice(3).split(/[\\/]/u).every(windowsName)))
