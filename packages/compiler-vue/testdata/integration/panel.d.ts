export declare const Panel: new () => {
  $props: {
    title: string
    quiet?: boolean
  }
  $slots: {
    default(): unknown
    footer?(): unknown
  }
}
