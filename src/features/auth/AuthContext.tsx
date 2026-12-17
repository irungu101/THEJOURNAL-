   const logout = useCallback(async (onSuccess?: () => void) => {
     // Prevent concurrent logouts
     if (logoutInProgressRef.current) return

     requestVersionRef.current += 1
     setIsLoading(false)

     try {
       await runAuthMutation(async () => {
         try {
           await authApi.logout()
         } catch (error) {
           if (!(error instanceof ApiError) || error.status !== 401) throw error
         }
         applyUser(null, true)
         setAuthError(null)
         onSuccess?.()
       })
     } finally {
       logoutInProgressRef.current = false
     }
   }, [applyUser, runAuthMutation])