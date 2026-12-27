type Component<Props> = new () => {
  $props: Props
  $slots: { default(): unknown }
}

export declare const VAvatar: Component<Record<never, never>>
export declare const VBtn: Component<{ variant: 'text' | 'flat' }>
export declare const VCard: Component<{ variant: 'flat' }>
export declare const VChip: Component<{ variant: 'flat' }>
export declare const VTable: Component<Record<never, never>>
