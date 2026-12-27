package com.phoneguard.app.data.api

import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.RequestBody
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.http.*
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import okhttp3.MediaType.Companion.toMediaType

interface GuardApiService {
    @POST("v1/pair")
    suspend fun pair(@Body request: PairRequest): Response<PairResponse>

    @POST("v1/device/heartbeat")
    suspend fun sendHeartbeat(
        @Header("Authorization") token: String,
        @Body request: HeartbeatRequest
    ): Response<HeartbeatResponse>

    @POST("v1/device/locations")
    suspend fun uploadLocations(
        @Header("Authorization") token: String,
        @Body request: LocationBatchRequest
    ): Response<Map<String, Int>>

    @POST("v1/device/events")
    suspend fun uploadEvents(
        @Header("Authorization") token: String,
        @Body request: EventsBatchRequest
    ): Response<Map<String, Int>>

    @Multipart
    @POST("v1/device/media")
    suspend fun uploadMedia(
        @Header("Authorization") token: String,
        @Part file: MultipartBody.Part,
        @Part("id") id: RequestBody,
        @Part("kind") kind: RequestBody,
        @Part("cam") cam: RequestBody?,
        @Part("eventId") eventId: RequestBody?,
        @Part("ts") ts: RequestBody,
        @Part("sha256") sha256: RequestBody
    ): Response<Map<String, String>>

    @GET("v1/device/commands")
    suspend fun getPendingCommands(
        @Header("Authorization") token: String
    ): Response<PendingCommandsResponse>

    @POST("v1/device/commands/{id}/ack")
    suspend fun ackCommand(
        @Header("Authorization") token: String,
        @Path("id") commandId: String
    ): Response<Map<String, Boolean>>

    @POST("v1/device/commands/{id}/result")
    suspend fun reportCommandResult(
        @Header("Authorization") token: String,
        @Path("id") commandId: String,
        @Body request: CommandResultRequest
    ): Response<Map<String, Boolean>>

    @GET("v1/device/config")
    suspend fun getConfig(
        @Header("Authorization") token: String
    ): Response<DeviceConfigBundleResponse>
}

object ApiClient {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
    }

    fun create(baseUrl: String): GuardApiService {
        val logging = HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BASIC
        }

        val okHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .addInterceptor(logging)
            .build()

        val contentType = "application/json".toMediaType()
        val safeUrl = if (baseUrl.endsWith("/")) baseUrl else "$baseUrl/"

        return Retrofit.Builder()
            .baseUrl(safeUrl)
            .client(okHttpClient)
            .addConverterFactory(json.asConverterFactory(contentType))
            .build()
            .create(GuardApiService::class.java)
    }
}
