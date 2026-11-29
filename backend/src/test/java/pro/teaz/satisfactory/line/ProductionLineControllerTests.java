package pro.teaz.satisfactory.line;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.jayway.jsonpath.JsonPath;

/** Runs with the real (prod) security, so ownership is checked per JWT subject. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles({ "prod", "test" })
class ProductionLineControllerTests {

	private static final String BODY = """
			{"name": "Frames", "config": {"item": "Desc_ModularFrame_C", "overclock": true, "recipes": {}}}""";

	@Autowired
	MockMvc mvc;

	private static RequestPostProcessor user(String sub) {
		return jwt().jwt(j -> j.subject(sub));
	}

	private String create(String sub) throws Exception {
		String response = mvc.perform(post("/api/lines").with(user(sub))
				.contentType(MediaType.APPLICATION_JSON).content(BODY))
				.andExpect(status().isCreated())
				.andExpect(jsonPath("$.item").value("Desc_ModularFrame_C"))
				.andExpect(jsonPath("$.config.overclock").value(true))
				.andReturn().getResponse().getContentAsString();
		return JsonPath.read(response, "$.id");
	}

	@Test
	void savesListsUpdatesAndDeletesOwnLines() throws Exception {
		String id = create("alice");

		mvc.perform(get("/api/lines").with(user("alice")))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[?(@.id == '" + id + "')].name").value("Frames"));

		mvc.perform(put("/api/lines/" + id).with(user("alice")).contentType(MediaType.APPLICATION_JSON)
				.content("""
						{"name": "Frames v2", "config": {"item": "Desc_Rotor_C"}}"""))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.name").value("Frames v2"))
				.andExpect(jsonPath("$.item").value("Desc_Rotor_C"));

		mvc.perform(delete("/api/lines/" + id).with(user("alice"))).andExpect(status().isNoContent());
		mvc.perform(get("/api/lines/" + id).with(user("alice"))).andExpect(status().isNotFound());
	}

	@Test
	void otherUsersCannotSeeOrChangeALine() throws Exception {
		String id = create("alice");

		mvc.perform(get("/api/lines").with(user("bob")))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$[?(@.id == '" + id + "')]").isEmpty());
		mvc.perform(get("/api/lines/" + id).with(user("bob"))).andExpect(status().isNotFound());
		mvc.perform(put("/api/lines/" + id).with(user("bob")).contentType(MediaType.APPLICATION_JSON).content(BODY))
				.andExpect(status().isNotFound());
		mvc.perform(delete("/api/lines/" + id).with(user("bob"))).andExpect(status().isNotFound());
	}

	@Test
	void rejectsConfigWithoutItem() throws Exception {
		mvc.perform(post("/api/lines").with(user("alice")).contentType(MediaType.APPLICATION_JSON)
				.content("""
						{"name": "Broken", "config": {"recipes": {}}}"""))
				.andExpect(status().isBadRequest());
		mvc.perform(post("/api/lines").with(user("alice")).contentType(MediaType.APPLICATION_JSON)
				.content("""
						{"name": " ", "config": {"item": "Desc_Rotor_C"}}"""))
				.andExpect(status().isBadRequest());
	}
}
