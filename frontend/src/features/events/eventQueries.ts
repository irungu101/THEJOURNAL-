import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { eventApi } from './eventApi'
import type {
  EventFilters,
  EventPage,
  EventPayload,
  EventTicketCheckoutPayload,
  EventTicketOrder,
  TicketTypePayload,
} from './eventTypes'

export const eventQueryKeys = {
  studioAll: ['studio', 'events'] as const,
  studio: (filters: EventFilters = {}) =>
    ['studio', 'events', 'list', filters] as const,
  detail: (id: number) => ['studio', 'events', 'detail', id] as const,
  tickets: (eventId: number) =>
    ['studio', 'events', 'tickets', eventId] as const,
  publicAll: ['public', 'events'] as const,
  publicList: (page: number) => ['public', 'events', 'list', page] as const,
  publicDetail: (slug: string) => ['public', 'events', 'detail', slug] as const,
  readerTickets: (userId: number, page = 1) =>
    ['reader', userId, 'event-tickets', page] as const,
}

export function useReaderTicketOrders(userId: number | undefined, page = 1) {
  return useQuery<EventPage<EventTicketOrder>>({
    queryKey: userId
      ? eventQueryKeys.readerTickets(userId, page)
      : (['reader', 'anonymous', 'event-tickets', page] as const),
    queryFn: () => eventApi.getReaderTicketOrders(page),
    enabled: userId !== undefined,
  })
}

export function useInitializeEventTicketCheckout() {
  return useMutation({
    mutationFn: (payload: EventTicketCheckoutPayload) =>
      eventApi.initializeEventTicketCheckout(payload),
  })
}

export function useVerifyEventTicket(userId: number | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (reference: string) => eventApi.verifyEventTicket(reference),
    onSettled: async () => {
      const invalidations = [
        queryClient.invalidateQueries({ queryKey: eventQueryKeys.publicAll }),
      ]
      if (userId !== undefined) {
        invalidations.push(
          queryClient.invalidateQueries({ queryKey: ['reader', userId] }),
        )
      }
      await Promise.all(invalidations)
    },
  })
}

export function useCreatorEvents(filters: EventFilters = {}) {
  return useQuery({
    queryKey: eventQueryKeys.studio(filters),
    queryFn: () => eventApi.getCreatorEvents(filters),
  })
}

export function useCreatorEvent(id: number | undefined) {
  return useQuery({
    queryKey: id
      ? eventQueryKeys.detail(id)
      : (['studio', 'events', 'detail', undefined] as const),
    queryFn: () => eventApi.getCreatorEvent(id as number),
    enabled: Boolean(id),
  })
}

export function useEventTicketTypes(eventId: number | undefined) {
  return useQuery({
    queryKey: eventId
      ? eventQueryKeys.tickets(eventId)
      : (['studio', 'events', 'tickets', undefined] as const),
    queryFn: () => eventApi.getTicketTypes(eventId as number),
    enabled: Boolean(eventId),
  })
}

export function usePublicEvents(page = 1, enabled = true) {
  return useQuery({
    queryKey: eventQueryKeys.publicList(page),
    queryFn: () => eventApi.getPublicEvents(page),
    enabled,
  })
}

export function usePublicEvent(slug: string | undefined) {
  return useQuery({
    queryKey: slug
      ? eventQueryKeys.publicDetail(slug)
      : (['public', 'events', 'detail', undefined] as const),
    queryFn: () => eventApi.getPublicEvent(slug as string),
    enabled: Boolean(slug),
  })
}

function invalidateEventLists(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: eventQueryKeys.studioAll }),
    queryClient.invalidateQueries({ queryKey: eventQueryKeys.publicAll }),
  ])
}

export function useCreateEvent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: EventPayload) => eventApi.createEvent(payload),
    onSuccess: () => invalidateEventLists(queryClient),
  })
}

export function useUpdateEvent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: Partial<EventPayload>
    }) => eventApi.updateEvent(id, payload),
    onSuccess: async (_data, { id }) => {
      queryClient.setQueryData(eventQueryKeys.detail(id), _data)
      await invalidateEventLists(queryClient)
    },
  })
}

export function useCreateTicketType(eventId: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: TicketTypePayload) =>
      eventApi.createTicketType(eventId, payload),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: eventQueryKeys.tickets(eventId),
        }),
        queryClient.invalidateQueries({
          queryKey: eventQueryKeys.detail(eventId),
        }),
        invalidateEventLists(queryClient),
      ]),
  })
}

export function useUpdateTicketType(eventId: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      ticketId,
      payload,
    }: {
      ticketId: number
      payload: Partial<TicketTypePayload>
    }) => eventApi.updateTicketType(eventId, ticketId, payload),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: eventQueryKeys.tickets(eventId),
        }),
        queryClient.invalidateQueries({
          queryKey: eventQueryKeys.detail(eventId),
        }),
        invalidateEventLists(queryClient),
      ]),
  })
}
