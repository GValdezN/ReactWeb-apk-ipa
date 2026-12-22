import org.gradle.api.Plugin
import org.gradle.api.Project

/** Anota propiedades, llamadas y bloques, sin entender ninguno. */
class Node {
    final Map values = [:]
    def propertyMissing(String n) { if (values.containsKey(n)) return values[n]; throw new MissingPropertyException(n, Node) }
    void propertyMissing(String n, v) { values[n] = v }
    def getDefaultProguardFile(String n) { n }
    def methodMissing(String n, args) {
        if (args.length && args[-1] instanceof Closure) {
            if (!(values[n] instanceof Node)) values[n] = new Node()
            Closure c = args[-1].clone(); c.delegate = values[n]; c.resolveStrategy = Closure.DELEGATE_FIRST; c()
            return values[n]
        }
        values[n] = args.length == 1 ? args[0] : args as List
    }
    Map flat(String p = '') { values.collectEntries { k, v -> v instanceof Node ? v.flat("$p$k.") : [("$p$k".toString()): v] } }
}

class FakeAndroid implements Plugin<Project> {
    void apply(Project p) {
        p.pluginManager.apply('java-library')
        def node = new Node()
        p.ext.android = { Closure c -> c.delegate = node; c.resolveStrategy = Closure.DELEGATE_FIRST; c() }
        ['androidTestImplementation'].each { p.configurations.create(it) }
        p.tasks.register('mobileReport') { doLast { node.flat().sort().each { k, v ->
            println "$k=${k.toLowerCase().contains('password') ? (v ? 'presente' : 'vacia') : v}" } } }
    }
}
