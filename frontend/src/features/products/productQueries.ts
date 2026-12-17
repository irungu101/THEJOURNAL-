import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { productApi } from './productApi'
import type {
  ProductCheckoutPayload,
  ProductFilters,
  ProductOrder,
  ProductPayload,
  ProductPage,
} from './productTypes'

export const productQueryKeys = {
  studioAll: ['studio', 'products'] as const,
  studio: (filters: ProductFilters = {}) =>
    ['studio', 'products', 'list', filters] as const,
  detail: (id: number) => ['studio', 'products', 'detail', id] as const,
  publicAll: ['public', 'products'] as const,
  publicList: (page: number) => ['public', 'products', 'list', page] as const,
  publicDetail: (slug: string) => ['public', 'products', 'detail', slug] as const,
  readerOrders: (userId: number, page = 1) =>
    ['reader', userId, 'product-orders', page] as const,
}

export function useCreatorProducts(filters: ProductFilters = {}) {
  return useQuery({
    queryKey: productQueryKeys.studio(filters),
    queryFn: () => productApi.getCreatorProducts(filters),
  })
}

export function useCreatorProduct(id: number | undefined) {
  return useQuery({
    queryKey: id
      ? productQueryKeys.detail(id)
      : (['studio', 'products', 'detail', undefined] as const),
    queryFn: () => productApi.getCreatorProduct(id as number),
    enabled: Boolean(id),
  })
}

export function usePublicProducts(page = 1) {
  return useQuery({
    queryKey: productQueryKeys.publicList(page),
    queryFn: () => productApi.getPublicProducts(page),
  })
}

export function usePublicProduct(slug: string | undefined) {
  return useQuery({
    queryKey: slug
      ? productQueryKeys.publicDetail(slug)
      : (['public', 'products', 'detail', undefined] as const),
    queryFn: () => productApi.getPublicProduct(slug as string),
    enabled: Boolean(slug),
  })
}

function invalidateProductLists(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: productQueryKeys.studioAll }),
    queryClient.invalidateQueries({ queryKey: productQueryKeys.publicAll }),
  ])
}

export function useCreateProduct() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: ProductPayload) => productApi.createProduct(payload),
    onSuccess: () => invalidateProductLists(queryClient),
  })
}

export function useReaderProductOrders(userId: number | undefined, page = 1) {
  return useQuery<ProductPage<ProductOrder>>({
    queryKey: userId
      ? productQueryKeys.readerOrders(userId, page)
      : (['reader', 'anonymous', 'product-orders', page] as const),
    queryFn: () => productApi.getReaderProductOrders(page),
    enabled: userId !== undefined,
  })
}

export function useInitializeProductCheckout() {
  return useMutation({
    mutationFn: (payload: ProductCheckoutPayload) =>
      productApi.initializeProductCheckout(payload),
  })
}

export function useVerifyProductOrder(userId: number | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (reference: string) => productApi.verifyProductOrder(reference),
    onSettled: async () => {
      const invalidations = [
        queryClient.invalidateQueries({ queryKey: productQueryKeys.publicAll }),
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

export function useUpdateProduct() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number
      payload: Partial<ProductPayload>
    }) => productApi.updateProduct(id, payload),
    onSuccess: async (data, { id }) => {
      queryClient.setQueryData(productQueryKeys.detail(id), data)
      await invalidateProductLists(queryClient)
    },
  })
}
