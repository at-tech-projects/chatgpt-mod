/** Sanitized local route and React contexts shared by the 26.1201 and 26.1209 profiles. */
export const from = "019052f5-bcee-7e00-9900-023456789abc"
export const to = "019052f5-bcee-7e00-9900-123456789abc"

const provider = (value: object) => ({ tag: 10, memoizedProps: { value } })

export const chatRoute = () => {
  const calls: string[] = []
  const location = { pathname: "/local/" + from }
  const scope = { clientThreadId: from, routeConversationId: from }
  const row = document.createElement("button")
  row.dataset["appActionSidebarThreadActive"] = "true"
  row.dataset["appActionSidebarThreadId"] = "local:" + from
  const main = document.createElement("main")
  main.dataset["appShellMainSurface"] = "true"
  const control = document.createElement("button")
  control.dataset["color"] = "primary"
  main.append(control)
  document.body.append(row, main)
  Object.assign(main, {
    __reactFiber$test: provider({ value: scope, get: () => null, watch: () => null }),
  })
  const install = (move: (path: string) => void | Promise<void>) => {
    const router = {
      state: { location },
      navigate: (path: string) => {
        calls.push(path)
        return move(path)
      },
    }
    Object.assign(control, { __reactFiber$test: provider({ router }) })
  }
  const show = (id: string) => {
    scope.routeConversationId = id
    scope.clientThreadId = id
    row.dataset["appActionSidebarThreadId"] = "local:" + id
  }
  return { calls, location, scope, row, install, show }
}
