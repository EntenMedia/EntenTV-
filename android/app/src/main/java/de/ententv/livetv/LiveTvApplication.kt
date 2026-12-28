package de.ententv.livetv

import android.app.Application
import de.ententv.livetv.core.db.LiveTvDatabase
import de.ententv.livetv.core.model.ProviderRegistry
import de.ententv.livetv.core.security.CredentialStore
import de.ententv.livetv.provider.ardzdf.ArdZdfProvider
import de.ententv.livetv.provider.fritzbox.FritzBoxProvider
import de.ententv.livetv.provider.joyn.JoynProvider
import de.ententv.livetv.provider.pluto.PlutoTvProvider
import de.ententv.livetv.provider.tuner.TifTunerManager
import de.ententv.livetv.provider.xiaomi.XiaomiTvPlusProvider
import de.ententv.livetv.provider.zattoo.ZattooProvider
import de.ententv.livetv.provider.zdfchannels.ZdfChannelsProvider

class LiveTvApplication : Application() {
    lateinit var database: LiveTvDatabase
        private set
    lateinit var credentialStore: CredentialStore
        private set
    lateinit var zattooProvider: ZattooProvider
        private set
    lateinit var joynProvider: JoynProvider
        private set
    lateinit var fritzBoxProvider: FritzBoxProvider
        private set
    lateinit var tunerManager: TifTunerManager
        private set
    lateinit var providerRegistry: ProviderRegistry
        private set

    override fun onCreate() {
        super.onCreate()
        database = LiveTvDatabase.get(this)
        credentialStore = CredentialStore(this)
        zattooProvider = ZattooProvider(credentialStore)
        joynProvider = JoynProvider()
        fritzBoxProvider = FritzBoxProvider(this)
        tunerManager = TifTunerManager(this)

        providerRegistry = ProviderRegistry(
            listOf(
                ArdZdfProvider(),
                ZdfChannelsProvider(),
                PlutoTvProvider(),
                zattooProvider,
                joynProvider,
                XiaomiTvPlusProvider(),
                fritzBoxProvider,
                tunerManager,
            )
        )
    }
}
